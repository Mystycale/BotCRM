#!/usr/bin/env bash
# ============================================================================
# Monitor de seguridad de login — BotCRM (Linux / macOS)
#
# Muestra todo el historico del archivo y luego sigue los nuevos eventos en
# tiempo real, coloreados por tipo. El backend sigue escribiendo en el archivo
# mientras vos miras (esto es solo lectura, no interfiere).
#
# Uso:  ./monitor.sh      (dale permisos una vez: chmod +x monitor.sh)
# ============================================================================
set -u

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG="$DIR/security-events.log"
touch "$LOG" 2>/dev/null || true

GRAY='\033[90m'; GREEN='\033[32m'; YELLOW='\033[33m'
MAGENTA='\033[35m'; RED='\033[31m'; CYAN='\033[36m'; RESET='\033[0m'

echo
echo -e "  ${CYAN}Monitor de seguridad de login — BotCRM${RESET}"
echo -e "  Leyenda:  ${GRAY}VIEW${RESET} (vista)  ${GREEN}OK${RESET} (exito)  ${YELLOW}FAIL${RESET} (fallo)  ${MAGENTA}COOLDOWN${RESET}  ${RED}BAN${RESET}"
echo -e "  ${GRAY}Ctrl+C para salir (el backend sigue registrando en el archivo).${RESET}"
echo -e "  ${GRAY}----------------------------------------------------------------------${RESET}"

# -n +1 = imprime desde la primera linea (historico) y luego sigue en vivo.
tail -n +1 -f "$LOG" | while IFS= read -r line; do
  [ -z "$line" ] && continue
  level=$(printf '%s' "$line" | awk -F'|' '{gsub(/^[ \t]+|[ \t]+$/,"",$2); print $2}')
  case "$level" in
    BAN)      printf "${RED}%s${RESET}\n" "$line";;
    COOLDOWN) printf "${MAGENTA}%s${RESET}\n" "$line";;
    FAIL)     printf "${YELLOW}%s${RESET}\n" "$line";;
    OK)       printf "${GREEN}%s${RESET}\n" "$line";;
    VIEW)     printf "${GRAY}%s${RESET}\n" "$line";;
    *)        printf "%s\n" "$line";;
  esac
done
