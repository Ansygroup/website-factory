#!/bin/sh
# Publish every preview to Cloudflare Pages in one deploy.
#
# A Pages deploy replaces the whole project: uploading a folder with one preview deletes every other
# preview from the project. So the staging folder is assembled from everything that should be live,
# every time, and the upload is one command. That is why this is a script and not a line somebody
# remembers.
#
# The token comes from the vault at deploy time and never lands in the repository or a log.
set -eu
STAGE=${1:-.factory/deploy}
rm -rf "$STAGE"
mkdir -p "$STAGE"
# The preview index, the case page and every published preview.
for entry in preview/*; do
  name=$(basename "$entry")
  case "$name" in
    *.png) continue ;;
  esac
  cp -R "$entry" "$STAGE/$name"
done
# The newest rebuild of a business is the one that should be live under its plain name.
# Nothing on this project should be indexed: the pages carry real businesses' names, and a concept
# rebuild that Google remembers is a permanent association the owner never agreed to.
printf 'User-agent: *\nDisallow: /\n' > "$STAGE/robots.txt"
find "$STAGE" -maxdepth 1 -type d | wc -l | xargs printf 'previews in this deploy: %s\n'
echo "$STAGE"
