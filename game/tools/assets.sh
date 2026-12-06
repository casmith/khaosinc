#!/usr/bin/env bash
# Sync assets that are kept out of git with the khaosinc-assets bucket on SeaweedFS S3.
#
#   tools/assets.sh push   # upload local music/ (MP3s + playlist.json), deleting removed tracks
#   tools/assets.sh pull   # download into local music/
#   tools/assets.sh ls     # list what is in the bucket
#
# Credentials: AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY if set, otherwise the khaosinc_rw_*
# fields of the "seaweedfs" item in the home-ops 1Password vault (needs the `op` CLI).
# Needs the AWS CLI. Run `node tools/make-playlist.mjs` before pushing after changing tracks.
set -euo pipefail

ENDPOINT=${KHAOSINC_S3_ENDPOINT:-https://s3.kalde.in}
BUCKET=${KHAOSINC_S3_BUCKET:-khaosinc-assets}
MUSIC_DIR=$(cd "$(dirname "$0")/../.." && pwd)/music

case ${1:-} in push|pull|ls) ;; *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;; esac

if [[ -z ${AWS_ACCESS_KEY_ID:-} || -z ${AWS_SECRET_ACCESS_KEY:-} ]]; then
  AWS_ACCESS_KEY_ID=$(op read "op://home-ops/seaweedfs/khaosinc_rw_access_key")
  AWS_SECRET_ACCESS_KEY=$(op read "op://home-ops/seaweedfs/khaosinc_rw_secret_key")
fi
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
export AWS_DEFAULT_REGION=${AWS_DEFAULT_REGION:-us-east-1}
# SeaweedFS does not need the newer default CRC checksums; only send them when required.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

s3() { aws --endpoint-url "$ENDPOINT" s3 "$@"; }

case ${1:-} in
  push)
    [[ -f $MUSIC_DIR/playlist.json ]] || { echo "no $MUSIC_DIR/playlist.json; run node tools/make-playlist.mjs" >&2; exit 1; }
    # The bucket is created once with SeaweedFS admin keys; khaosinc_rw may not create buckets.
    s3 sync "$MUSIC_DIR/" "s3://$BUCKET/music/" --delete --exclude '*' \
      --include '*.mp3' --include '*.ogg' --include '*.m4a' --include '*.wav' --include '*.flac' \
      --include 'playlist.json'
    ;;
  pull)
    mkdir -p "$MUSIC_DIR"
    s3 sync "s3://$BUCKET/music/" "$MUSIC_DIR/"
    ;;
  ls)
    s3 ls --recursive --human-readable "s3://$BUCKET/"
    ;;
esac
