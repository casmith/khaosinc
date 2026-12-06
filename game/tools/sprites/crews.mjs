// Battle-sprite descriptions per crew. attack: gun | melee | fist | magic (picks the attack skeletons).
export const STYLE = 'pixel art, 16-bit 1990s PC game sprite, single full body character, gritty cyberpunk street fantasy, detailed shading, isolated on a plain flat pure white background, no shadow, centered, full figure visible head to feet';
export const NEGATIVE = 'blurry, photo, 3d render, text, watermark, signature, logo, multiple characters, crowd, cropped, cut off feet, out of frame, scenery, floor, frame, border, extra limbs, extra arms, deformed hands, anime chibi, dark background, gradient background, ground shadow';

export const ACTION = {
  idle: 'standing ready, side view facing right',
  'gun-1': 'aiming a gun forward with arm extended, side view facing right',
  'gun-2': 'firing a gun forward with bright muzzle flash, recoil, side view facing right',
  'melee-1': 'weapon raised high overhead winding up to strike, side view facing right',
  'melee-2': 'swinging weapon forward and down in a powerful strike, lunging, side view facing right',
  'fist-1': 'fists raised in a fighting stance, side view facing right',
  'fist-2': 'throwing a straight punch forward with arm fully extended, side view facing right',
  'magic-1': 'gathering glowing magical energy between both hands at the chest, side view facing right',
  'magic-2': 'both arms thrust forward casting a bright glowing spell blast from the hands, side view facing right',
  'hit-1': 'struck and recoiling backward in pain, leaning back, staggering, side view facing right',
  'hit-2': 'hunched over wounded, clutching stomach in pain, side view facing right',
};

export const SPRITES = {
  // placeholder used by every crew that has no sheet of its own yet
  generic: { attack: 'gun', desc: 'anonymous cyberpunk street ganger, dark gray hooded jacket, worn cargo pants, combat boots, face half-covered by a black bandana, holding a heavy pistol' },
  'prime-runners': { attack: 'gun', desc: 'street samurai shadowrunner, dark gray armored trench coat, black mirrored cyber sunglasses, short dark hair, holding a silenced heavy pistol' },
  'road-trolls': { attack: 'melee', desc: 'huge hulking troll biker with curved horns, gray warty skin, tusks, bare muscular arms, studded black leather vest, no cape, goggles on forehead, gripping a huge spiked steel club' },
  'wiccan-coven': { attack: 'magic', desc: 'street witch mage woman with auburn hair, dark green hooded robe, crystal pendant, casting a glowing green spell from her hands' },
  'razorgirl-sisterhood': { attack: 'fist', desc: 'cyberpunk razorgirl woman, black leather jacket, short black bob hair, chrome cyberware, glowing magenta cybereyes, long razor claws extending from her knuckles' },
};
