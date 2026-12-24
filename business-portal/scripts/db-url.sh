# Sourced by backup-db.sh and restore-db.sh.
# clean_db_url "<value>" ["<secret name>"] prints the connection string without the spaces,
# line breaks or quotes a phone paste tends to add, or explains what is wrong
# and fails. It never prints the value itself (it holds the database password).
clean_db_url() {
  local v="$1" label="${2:-BUSINESS_DB_URL}"
  v="${v//$'\r'/}"
  v="${v//$'\n'/}"
  v="$(printf '%s' "$v" | sed -E "s/^[[:space:]\"'\`]+//; s/[[:space:]\"'\`]+\$//")"
  local why=""
  case "$v" in
    "") why="it is empty." ;;
    psql\ *|*" -h "*) why="it is a psql command. Copy the URI form instead (it starts with postgresql://)." ;;
    postgres://*|postgresql://*) ;;
    *) why="it does not start with postgresql:// (copy the whole URI, from postgresql:// to the end)." ;;
  esac
  if [ -z "$why" ]; then
    case "$v" in
      *"[YOUR-PASSWORD]"*|*"[YOUR_PASSWORD]"*) why="it still has [YOUR-PASSWORD] in it: put the database password there, without the brackets." ;;
      *@db.*.supabase.co*) why="it is the Direct connection, which GitHub cannot reach. Use Connect → Session pooler instead." ;;
      *" "*) why="it has a space in the middle; copy it again in one piece." ;;
    esac
  fi
  if [ -n "$why" ]; then
    local tag=""; [ -n "${GITHUB_ACTIONS:-}" ] && tag="::error::"
    echo "${tag}${label} is not usable: $why" >&2
    echo "Expected: postgresql://postgres.<project-ref>:<password>@aws-<n>-<region>.pooler.supabase.com:5432/postgres" >&2
    return 1
  fi
  printf '%s' "$v"
}
