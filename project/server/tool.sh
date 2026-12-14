#!/usr/bin/env bash

# builds tools, then runs one of them with the provided parameters
#   ./tool.sh index-seed-git --repository <clone> --domain <index domain>

set -eu

cd "$(dirname "$0")"

if [ "${#}" -eq 0 ]; then
	echo "usage: $0 <tool> [parameters...]" >&2
	echo "tools:" >&2
	make --no-print-directory --silent tool >&2
	for tool in out/tool/*.mjs; do
		name=$(basename "$tool" .mjs)
		# spawned by the database supervisor rather than run directly
		[ "$name" = "worker-database" ] || echo "  ${name}" >&2
	done
	exit 1
fi

name="${1}"
shift

make --no-print-directory --silent tool

if [ ! -f "out/tool/${name}.mjs" ]; then
	echo "unknown tool <${name}>, run without parameters to list them" >&2
	exit 1
fi

exec node --enable-source-maps --no-warnings=ExperimentalWarning "out/tool/${name}.mjs" "$@"
