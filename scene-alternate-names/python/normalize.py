import json
import sys

import stashapi.log as log
from stashapi.stashapp import StashInterface

FIELD_KEY = "alternate_titles"
PLUGIN_ID = "scene-alternate-names"


def normalize_alternate_titles(value):
    if value is None:
        return ""

    if not isinstance(value, str):
        value = str(value)

    lines = [line.strip() for line in value.replace("\r\n", "\n").split("\n")]
    lines = [line for line in lines if line]

    seen = set()
    unique = []
    for line in lines:
        key = line.casefold()
        if key in seen:
            continue
        seen.add(key)
        unique.append(line)

    return "\n".join(unique)


def get_custom_fields(scene):
    custom_fields = scene.get("custom_fields") or {}
    if not isinstance(custom_fields, dict):
        return {}
    return custom_fields


def process_hook(stash, scene_id):
    scene = stash.find_scene(scene_id, fragment="id custom_fields")
    if not scene:
        log.debug(f"Scene {scene_id} not found for alternate title normalization")
        return

    custom_fields = get_custom_fields(scene)
    current = custom_fields.get(FIELD_KEY, "")
    normalized = normalize_alternate_titles(current)

    if normalized == current:
        log.debug(f"Alternate titles already normalized for scene {scene_id}")
        return

    log.info(f"Normalizing alternate titles for scene {scene_id}")

    if normalized:
        stash.update_scene(
            {
                "id": scene_id,
                "custom_fields": {
                    "partial": {
                        FIELD_KEY: normalized,
                    }
                },
            }
        )
    else:
        stash.update_scene(
            {
                "id": scene_id,
                "custom_fields": {
                    "remove": [FIELD_KEY],
                },
            }
        )


def main():
    json_input = json.loads(sys.stdin.read())
    args = json_input.get("args", {})

    hook_context = args.get("hookContext")
    if not hook_context:
        return

    hook_type = hook_context.get("type", "")
    if hook_type not in ("Scene.Update.Post", "Scene.Create.Post"):
        return

    if hook_type == "Scene.Update.Post":
        input_fields = hook_context.get("inputFields") or []
        if "custom_fields" not in input_fields:
            return

    scene_id = hook_context.get("id")
    if scene_id is None:
        return

    stash = StashInterface(json_input["server_connection"])
    process_hook(stash, scene_id)


if __name__ == "__main__":
    main()
