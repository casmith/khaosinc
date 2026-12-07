// Tiny ComfyUI API client: upload images, queue a workflow, wait, fetch outputs.
const HOST = process.env.COMFY || 'http://127.0.0.1:8188';

export async function upload(name, buf) {
  const fd = new FormData();
  fd.append('image', new Blob([buf], { type: 'image/png' }), name);
  fd.append('overwrite', 'true');
  const r = await fetch(`${HOST}/upload/image`, { method: 'POST', body: fd });
  if (!r.ok) throw new Error(`upload ${name}: ${r.status} ${await r.text()}`);
  return (await r.json()).name;
}

export async function run(workflow) {
  const r = await fetch(`${HOST}/prompt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: workflow }) });
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(`queue: ${JSON.stringify(j.error || j.node_errors || j)}`);
  const id = j.prompt_id;
  for (;;) {
    await new Promise((res) => setTimeout(res, 700));
    const h = await (await fetch(`${HOST}/history/${id}`)).json();
    const e = h[id]; if (!e) continue;
    if (e.status?.status_str === 'error') throw new Error(`run failed: ${JSON.stringify(e.status.messages?.slice(-1))}`);
    if (!e.status?.completed) continue;
    const imgs = Object.values(e.outputs).flatMap((o) => o.images || []);
    return Promise.all(imgs.map(async (im) => Buffer.from(await (await fetch(`${HOST}/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder)}&type=${im.type}`)).arrayBuffer())));
  }
}

export async function alive() { try { return (await fetch(`${HOST}/system_stats`)).ok; } catch { return false; } }

// SDXL + pixel-art LoRA + OpenPose ControlNet, optionally IP-Adapter on a reference image for consistency.
export function workflow({ prompt, negative, pose, ref, seed, batch = 1, steps = 28, cfg = 6.5, lora = 0.9, control = 0.9, controlEnd = 0.85, ipWeight = 0.75, size = 1024, prefix = 'sprite' }) {
  const w = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' } },
    2: { class_type: 'LoraLoader', inputs: { model: ['1', 0], clip: ['1', 1], lora_name: 'pixel-art-xl.safetensors', strength_model: lora, strength_clip: lora } },
    3: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 1], text: prompt } },
    4: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 1], text: negative } },
    5: { class_type: 'LoadImage', inputs: { image: pose } },
    6: { class_type: 'ControlNetLoader', inputs: { control_net_name: 'openpose_sdxl_xinsir.safetensors' } },
    7: { class_type: 'ControlNetApplyAdvanced', inputs: { positive: ['3', 0], negative: ['4', 0], control_net: ['6', 0], image: ['5', 0], strength: control, start_percent: 0, end_percent: controlEnd } },
    8: { class_type: 'EmptyLatentImage', inputs: { width: size, height: size, batch_size: batch } },
    9: { class_type: 'KSampler', inputs: { model: ['2', 0], seed, steps, cfg, sampler_name: 'dpmpp_2m', scheduler: 'karras', positive: ['7', 0], negative: ['7', 1], latent_image: ['8', 0], denoise: 1 } },
    10: { class_type: 'VAEDecode', inputs: { samples: ['9', 0], vae: ['1', 2] } },
    11: { class_type: 'SaveImage', inputs: { images: ['10', 0], filename_prefix: prefix } },
  };
  if (ref) {
    w[12] = { class_type: 'LoadImage', inputs: { image: ref } };
    w[13] = { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['2', 0], preset: 'PLUS (high strength)' } };
    w[14] = { class_type: 'IPAdapterAdvanced', inputs: { model: ['13', 0], ipadapter: ['13', 1], image: ['12', 0], weight: ipWeight, weight_type: 'linear', combine_embeds: 'concat', start_at: 0, end_at: 1, embeds_scaling: 'V only' } };
    w[9].inputs.model = ['14', 0];
  }
  return w;
}

// Plain txt2img scene: SDXL + pixel-art LoRA, no pose control. Used for venue art.
export function sceneWorkflow({ prompt, negative, seed, batch = 1, steps = 30, cfg = 6.5, lora = 0.8, width = 1216, height = 768, prefix = 'scene', ref = null, ipWeight = 0.5, init = null, denoise = 1 }) {
  const w = {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sd_xl_base_1.0.safetensors' } },
    2: { class_type: 'LoraLoader', inputs: { model: ['1', 0], clip: ['1', 1], lora_name: 'pixel-art-xl.safetensors', strength_model: lora, strength_clip: lora } },
    3: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 1], text: prompt } },
    4: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 1], text: negative } },
    8: { class_type: 'EmptyLatentImage', inputs: { width, height, batch_size: batch } },
    9: { class_type: 'KSampler', inputs: { model: ['2', 0], seed, steps, cfg, sampler_name: 'dpmpp_2m', scheduler: 'karras', positive: ['3', 0], negative: ['4', 0], latent_image: ['8', 0], denoise } },
    10: { class_type: 'VAEDecode', inputs: { samples: ['9', 0], vae: ['1', 2] } },
    11: { class_type: 'SaveImage', inputs: { images: ['10', 0], filename_prefix: prefix } },
  };
  // Optional img2img start (an uploaded image name): keeps its layout, e.g. exact lettering, at denoise < 1.
  if (init) {
    w[15] = { class_type: 'LoadImage', inputs: { image: init } };
    w[16] = { class_type: 'VAEEncode', inputs: { pixels: ['15', 0], vae: ['1', 2] } };
    w[8] = { class_type: 'RepeatLatentBatch', inputs: { samples: ['16', 0], amount: batch } };
  }
  // Optional IP-Adapter reference (an uploaded image name) to keep a character's look.
  if (ref) {
    w[12] = { class_type: 'LoadImage', inputs: { image: ref } };
    w[13] = { class_type: 'IPAdapterUnifiedLoader', inputs: { model: ['2', 0], preset: 'PLUS (high strength)' } };
    w[14] = { class_type: 'IPAdapterAdvanced', inputs: { model: ['13', 0], ipadapter: ['13', 1], image: ['12', 0], weight: ipWeight, weight_type: 'linear', combine_embeds: 'concat', start_at: 0, end_at: 0.8, embeds_scaling: 'V only' } };
    w[9].inputs.model = ['14', 0];
  }
  return w;
}
