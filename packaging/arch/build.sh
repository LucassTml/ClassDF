#!/bin/bash
# From a checkout on Arch: npm install && npm run dist:linux && packaging/arch/build.sh
# Leaves classdf-<version>-linux-x64.tar.gz (runs anywhere) and the .pkg.tar.zst (install with pacman -U) in dist/.
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' package.json) name="classdf-$version" work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp -r dist/linux-unpacked "$work/$name"
find "$work/$name" -type d -exec chmod 755 {} + ; find "$work/$name" -type f -exec chmod 644 {} +
chmod 755 "$work/$name/"{classdf,chrome_crashpad_handler,chrome-sandbox,*.so*}
tar --owner=0 --group=0 --numeric-owner -C "$work" -czf "dist/$name-linux-x64.tar.gz" "$name"
mkdir "$work/pkg"; cp packaging/arch/{PKGBUILD,classdf.desktop,classdf.sh,classdf.xml,classdf.png} "dist/$name-linux-x64.tar.gz" "$work/pkg/"
sed -i "s/^pkgver=.*/pkgver=$version/" "$work/pkg/PKGBUILD"
(cd "$work/pkg" && PKGDEST="$PWD" makepkg -f --nodeps "$@")
cp "$work/pkg/"*.pkg.tar.zst dist/
ls -lh dist/*.tar.*
