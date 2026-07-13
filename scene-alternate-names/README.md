# Scene Alternate Names

A Vexxx/Stash plugin that adds **alternate titles** to scenes — useful when content has multiple names (e.g. anime with English and Japanese titles, or different release names on other platforms).

## Features

- **Dedicated editor** on the scene edit form for alternate titles (one per line)
- **Display** on scene details and optionally on scene cards
- **Search** alternate titles from the Scenes list search box
- **Vexxx Cmd+K global search** includes alternate title matches (can be disabled in settings)
- **Automatic normalization** via Python hook (trim whitespace, remove duplicates)

## Data storage

Alternate titles are stored in the scene custom field `alternate_titles` as a newline-separated string. The primary `title` field is never changed.

Example:

```
Your Name.
君の名は。
```

## Installation

1. Copy or symlink this entire `scene-alternate-names` folder into your Vexxx `plugins/` directory.
2. In Vexxx, go to **Settings → Plugins** and click **Reload plugins**.
3. If prompted, allow pip to install `stashapp-tools` from `requirements.txt`.

## Settings

Configure under **Settings → Plugins → Scene Alternate Names**:

| Setting | Default | Description |
| --- | --- | --- |
| Show on scene cards | Off | Show the first alternate title on scene cards when `custom_fields` are present in the scene query |
| Search in global search (Cmd+K) | On | Merge alternate-title matches into Vexxx global search results |

## Usage

1. Open any scene.
2. In the tab area (above Details / Queue / Edit tabs), find the **Alternate Titles** box.
3. Enter one alternate name per line, then click **Save Alternate Titles**.
4. Search for any stored alternate name from the Scenes page or Cmd+K global search.

> **Note for Vexxx users:** Vexxx's scene edit form does not include the stock Stash custom-fields UI, so this plugin provides its own editor on the scene page instead of inside the Edit tab.

## Advanced filtering

Alternate titles can also be filtered without this plugin's search augmentation using **Custom Fields** filters:

- Field: `alternate_titles`
- Modifier: **includes**
- Value: your search term

## Testing checklist

1. Edit a scene and add `君の名は。` and `Your Name.` as alternate titles; save.
2. Confirm the primary title is unchanged.
3. Search `君の名は` on the Scenes page — the scene should appear.
4. Search `Your Name` via Cmd+K — the scene should appear under Scenes.
5. Remove all alternate lines, save — the custom field should be cleared.

## Limitations

- Custom fields store a single string, not a structured list (newlines separate entries).
- Search uses substring matching; store both romanizations if you need both to match.
- `PluginApi` is experimental — test after Vexxx upgrades.
- Scene cards only show alternate titles when `custom_fields` are included in the scene query.

## Troubleshooting

**Scene page hangs on load**

Older versions of this plugin could deadlock the UI by intercepting their own settings GraphQL request. Update to the latest plugin files, then **Settings → Plugins → Reload plugins** and hard-refresh the browser (`Ctrl+Shift+R`).

If issues persist, temporarily disable the plugin from the Plugins page and report what you see in the browser console (`F12` → Console). Look for messages starting with `[scene-alternate-names]`.

## Requirements

- Vexxx or Stash with custom fields support (Stash 0.31+)
- Python 3 with `stashapp-tools` (for the normalization hook)
