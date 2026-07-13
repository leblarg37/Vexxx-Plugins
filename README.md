# Vexxx Plugins

A collection of plugins for [Vexxx](https://github.com/Serechops/vexxx-stash) (a Stash fork). Each plugin lives in its own subdirectory so ideas stay separate and easy to maintain.

## Plugins

| Plugin | Description |
| --- | --- |
| [scene-alternate-names](scene-alternate-names/) | Store and search alternate scene titles (e.g. English + Japanese names) |

## Installation

1. Copy or symlink a plugin folder into your Vexxx `plugins/` directory (the same folder Stash uses for plugin YAML files).
2. Open **Settings → Plugins** in Vexxx and reload plugins.
3. For plugins with Python tasks, ensure Python and `stashapp-tools` are available (Vexxx can install pip requirements automatically on plugin install).

Example (symlink on Windows, run as Administrator if needed):

```powershell
New-Item -ItemType SymbolicLink -Path "C:\path\to\vexxx\plugins\scene-alternate-names" -Target "D:\dev\Projects\Vexxx Plugins\scene-alternate-names"
```

## Development

Each plugin is self-contained with its own `README.md`, manifest (`.yml`), and source files. Add new plugins as sibling directories under this repository root.
