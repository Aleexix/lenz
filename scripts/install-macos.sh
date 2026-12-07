#!/bin/sh
# Instala la última versión de Lenz en macOS:
#   curl -fsSL https://aleexix.github.io/lenz-releases/install.sh | sh
# Baja la app de GitHub, la copia en Aplicaciones y la abre. No instala nada más.
set -eu

URL="https://github.com/Aleexix/lenz-releases/releases/latest/download/Lenz_universal.app.tar.gz"

fail() {
  echo "Error: $1" >&2
  exit 1
}

# Todo va en una función: si la descarga de este archivo se corta, no se ejecuta a medias.
main() {
  [ "$(uname -s)" = "Darwin" ] || fail "este instalador es solo para macOS."
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 12 ] || fail "Lenz necesita macOS 12 o superior."

  # Sin permisos de administrador se instala en la carpeta Aplicaciones del usuario.
  apps="/Applications"
  if [ ! -w "$apps" ]; then
    apps="$HOME/Applications"
    mkdir -p "$apps"
  fi

  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT

  echo "Descargando Lenz…"
  curl -fL --progress-bar "$URL" -o "$tmp/lenz.tar.gz" || fail "no se pudo descargar Lenz."
  tar -xzf "$tmp/lenz.tar.gz" -C "$tmp"
  codesign --verify --deep --strict "$tmp/Lenz.app" || fail "la descarga está incompleta. Prueba otra vez."

  # Con llaves: el sh de macOS (bash 3.2) toma el "…" pegado como parte del nombre.
  echo "Instalando en ${apps}…"
  # Cierra la ventana si estaba abierta; las terminales siguen vivas en el daemon.
  if pkill -x lenz-desktop 2>/dev/null; then sleep 1; fi
  rm -rf "$apps/Lenz.app"
  mv "$tmp/Lenz.app" "$apps/Lenz.app"

  echo "Listo. Abriendo Lenz…"
  open "$apps/Lenz.app"
}

main
