#!/bin/sh
set -eu

software_compositing=false
if [ "${1:-}" = --software-compositing ]; then
    software_compositing=true
    shift
fi
if [ "$#" -ne 1 ] || [ ! -f "$1" ] || [ ! -x "$1" ]; then
    printf 'Usage: %s [--software-compositing] <built BorgDock executable>\n' "$0" >&2
    exit 2
fi

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
data_dir=${XDG_DATA_HOME:-"$HOME/.local/share"}
app_dir=$data_dir/borgdock
extension_id=borgdock-placement@borgdock.dev
extension_dir=$data_dir/gnome-shell/extensions/$extension_id
launcher=$app_dir/borgdock

glib-compile-schemas --strict --dry-run "$script_dir/gnome-extension/schemas"
install -Dm755 -- "$1" "$app_dir/borgdock.bin"
install -Dm644 -- "$script_dir/../src-tauri/icons/icon.png" \
    "$data_dir/icons/hicolor/512x512/apps/com.borgdock.app.png"

{
    printf '#!/bin/sh\n'
    if "$software_compositing"; then
        cat <<'SH'
if [ "${XDG_SESSION_TYPE:-}" = wayland ]; then
    : "${WEBKIT_DISABLE_COMPOSITING_MODE:=1}"
    export WEBKIT_DISABLE_COMPOSITING_MODE
fi
SH
    fi
    cat <<'SH'
exec "$(dirname -- "$0")/borgdock.bin" "$@"
SH
} > "$launcher"
chmod 755 "$launcher"

mkdir -p -- "$data_dir/applications"
cat > "$data_dir/applications/com.borgdock.app.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=BorgDock
Comment=Review and manage pull requests
Exec=sh -c "exec \\"\\${XDG_DATA_HOME:-\\$HOME/.local/share}/borgdock/borgdock\\" \\"\\$@\\"" borgdock %u
Icon=com.borgdock.app
Terminal=false
Categories=Development;
MimeType=x-scheme-handler/borgdock;
StartupNotify=true
StartupWMClass=com.borgdock.app
DESKTOP

for file in extension.js metadata.json schemas/com.borgdock.shortcuts.gschema.xml; do
    install -Dm644 -- "$script_dir/gnome-extension/$file" "$extension_dir/$file"
done
glib-compile-schemas --strict "$extension_dir/schemas"

printf 'Installed BorgDock and its GNOME extension for the current user.\n'
printf 'Enable the extension with: gnome-extensions enable %s\n' "$extension_id"
