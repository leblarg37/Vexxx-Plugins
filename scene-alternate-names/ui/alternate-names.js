(() => {
  const FIELD_KEY = "alternate_titles";
  const PLUGIN_ID = "scene-alternate-names";
  const MIN_GLOBAL_SEARCH_LENGTH = 2;
  const LOG_PREFIX = "[scene-alternate-names]";

  const DEFAULT_SETTINGS = {
    showOnCards: false,
    searchGlobal: true,
  };

  const ALIAS_SEARCH_QUERY = `
    query SceneAlternateTitlesSearch($term: String!, $per_page: Int, $page: Int) {
      findScenes(
        filter: { per_page: $per_page, page: $page }
        scene_filter: {
          custom_fields: [{
            field: "alternate_titles"
            modifier: INCLUDES
            value: [$term]
          }]
        }
      ) {
        count
        scenes {
          id
          title
          code
          details
          director
          urls
          date
          rating100
          o_counter
          organized
          interactive
          interactive_speed
          resume_time
          play_duration
          play_count
          custom_fields
          files {
            id
            path
            basename
            size
            duration
            video_codec
            audio_codec
            width
            height
            framerate
            bitrate
          }
          paths {
            screenshot
            preview
            stream
            webp
            vtt
            sprite
            funscript
            interactive_heatmap
            caption
          }
          scene_markers {
            id
            title
            seconds
            primary_tag {
              id
              name
            }
          }
          galleries {
            id
            title
          }
          studio {
            id
            name
            image_path
          }
          groups {
            scene_index
            group {
              id
              name
              front_image_path
            }
          }
          tags {
            id
            name
          }
          performers {
            id
            name
            disambiguation
            gender
            favorite
            image_path
          }
          stash_ids {
            endpoint
            stash_id
            updated_at
          }
        }
      }
    }
  `;

  const SCENE_CUSTOM_FIELDS_QUERY = `
    query SceneAlternateTitlesById($id: ID!) {
      findScene(id: $id) {
        id
        custom_fields
      }
    }
  `;

  const SCENE_UPDATE_MUTATION = `
    mutation SceneAlternateTitlesUpdate($input: SceneUpdateInput!) {
      sceneUpdate(input: $input) {
        id
        custom_fields
      }
    }
  `;

  let settingsCache = { ...DEFAULT_SETTINGS };
  let settingsLoaded = false;
  let settingsPromise = null;

  function pluginFetch(url, options) {
    const fetchImpl =
      window.sceneAlternateNamesOriginalFetch ?? window.fetch.bind(window);
    const headers = {
      ...(options?.headers ?? {}),
      "X-SAN-Bypass": "1",
    };
    return fetchImpl(url, { ...options, headers });
  }

  function waitForPluginApi(callback) {
    if (window.PluginApi) {
      callback(window.PluginApi);
      return;
    }
    window.setTimeout(() => waitForPluginApi(callback), 100);
  }

  function normalizeAliasValue(value) {
    if (value === null || value === undefined) {
      return "";
    }
    if (typeof value === "string") {
      return value;
    }
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    return "";
  }

  function parseAliases(value) {
    const normalized = normalizeAliasValue(value);
    if (!normalized) {
      return [];
    }
    return normalized
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  }

  function serializeAliases(lines) {
    return lines
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n");
  }

  function buildCustomFieldsUpdate(serialized) {
    if (serialized) {
      return {
        partial: {
          [FIELD_KEY]: serialized,
        },
      };
    }
    return {
      remove: [FIELD_KEY],
    };
  }

  async function loadSettings() {
    if (settingsLoaded) {
      return settingsCache;
    }
    if (settingsPromise) {
      return settingsPromise;
    }

    settingsPromise = (async () => {
      try {
        const response = await pluginFetch("/graphql", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            query: "query Configuration { configuration { plugins } }",
          }),
        });
        const json = await response.json();
        const pluginSettings =
          json?.data?.configuration?.plugins?.[PLUGIN_ID] ?? {};
        settingsCache = {
          showOnCards: !!pluginSettings.showOnCards,
          searchGlobal: pluginSettings.searchGlobal !== false,
        };
      } catch (error) {
        console.warn(`${LOG_PREFIX} Failed to load settings`, error);
        settingsCache = { ...DEFAULT_SETTINGS };
      } finally {
        settingsLoaded = true;
      }
      return settingsCache;
    })();

    return settingsPromise;
  }

  async function fetchSceneAlternateTitles(sceneId) {
    if (!sceneId) {
      return "";
    }

    const response = await pluginFetch("/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        query: SCENE_CUSTOM_FIELDS_QUERY,
        variables: { id: String(sceneId) },
      }),
    });

    const json = await response.json();
    const customFields = json?.data?.findScene?.custom_fields;
    if (!customFields || typeof customFields !== "object") {
      return "";
    }
    return normalizeAliasValue(customFields[FIELD_KEY]);
  }

  async function saveSceneAlternateTitles(sceneId, serialized) {
    const response = await pluginFetch("/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        query: SCENE_UPDATE_MUTATION,
        variables: {
          input: {
            id: String(sceneId),
            custom_fields: buildCustomFieldsUpdate(serialized),
          },
        },
      }),
    });

    const json = await response.json();
    if (json?.errors?.length) {
      throw new Error(json.errors[0]?.message || "Failed to save alternate titles");
    }
    return json?.data?.sceneUpdate;
  }

  function extractSearchContext(requestInfo) {
    const body = requestInfo?.config?.body;
    if (!body) {
      return null;
    }

    let parsed;
    try {
      parsed = typeof body === "string" ? JSON.parse(body) : body;
    } catch {
      return null;
    }

    const operationName = parsed.operationName ?? "";
    const variables = parsed.variables ?? {};

    if (operationName === "GlobalSearch") {
      const term = variables.term;
      if (term && String(term).trim().length >= MIN_GLOBAL_SEARCH_LENGTH) {
        return {
          type: "global",
          term: String(term).trim(),
          perPage: variables.per_page ?? 8,
          page: 1,
        };
      }
    }

    if (operationName === "FindScenes") {
      const q = variables.filter?.q;
      if (q && String(q).trim()) {
        return {
          type: "scenes",
          term: String(q).trim(),
          perPage: variables.filter?.per_page ?? 40,
          page: variables.filter?.page ?? 1,
        };
      }
    }

    return null;
  }

  function mergeSceneResultBlocks(existingBlock, additionalScenes) {
    if (!existingBlock || !Array.isArray(existingBlock.scenes)) {
      return existingBlock;
    }

    const existingIds = new Set(
      existingBlock.scenes.map((scene) => String(scene.id))
    );
    const mergedScenes = [...existingBlock.scenes];

    for (const scene of additionalScenes) {
      if (!existingIds.has(String(scene.id))) {
        mergedScenes.push(scene);
        existingIds.add(String(scene.id));
      }
    }

    return {
      ...existingBlock,
      count: Math.max(existingBlock.count ?? 0, mergedScenes.length),
      scenes: mergedScenes,
    };
  }

  async function fetchAliasScenes(term, perPage, page) {
    const response = await pluginFetch("/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        query: ALIAS_SEARCH_QUERY,
        variables: {
          term,
          per_page: perPage,
          page,
        },
      }),
    });

    const json = await response.json();
    if (json?.errors?.length) {
      console.warn(`${LOG_PREFIX} Alias search failed`, json.errors);
      return [];
    }
    return json?.data?.findScenes?.scenes ?? [];
  }

  function cloneJsonResponse(response, json) {
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(JSON.stringify(json), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  async function augmentGraphqlResponse(requestInfo, response) {
    const context = extractSearchContext(requestInfo);
    if (!context) {
      return response;
    }

    if (context.type === "global") {
      const settings = await loadSettings();
      if (!settings.searchGlobal) {
        return response;
      }
    }

    try {
      const clone = response.clone();
      const json = await clone.json();
      if (!json?.data) {
        return response;
      }

      const aliasScenes = await fetchAliasScenes(
        context.term,
        context.perPage,
        context.page
      );
      if (!aliasScenes.length) {
        return response;
      }

      if (context.type === "global" && json.data.scenes) {
        json.data.scenes = mergeSceneResultBlocks(
          json.data.scenes,
          aliasScenes
        );
      } else if (context.type === "scenes" && json.data.findScenes) {
        json.data.findScenes = mergeSceneResultBlocks(
          json.data.findScenes,
          aliasScenes
        );
      } else {
        return response;
      }

      return cloneJsonResponse(response, json);
    } catch (error) {
      console.warn(`${LOG_PREFIX} Search augmentation failed`, error);
      return response;
    }
  }

  function registerSearchAugmentation() {
    if (!window.sceneAlternateNamesFetchInterceptor) {
      window.setTimeout(registerSearchAugmentation, 50);
      return;
    }

    window.sceneAlternateNamesFetchInterceptor.addListener(
      augmentGraphqlResponse
    );
  }

  function safePatch(patch, type, component, handler) {
    try {
      patch[type](component, (...args) => {
        try {
          const result = handler(...args);
          if (type === "before" && !Array.isArray(result)) {
            console.error(
              `${LOG_PREFIX} before patch for ${component} must return an args array`
            );
            return args;
          }
          return result;
        } catch (error) {
          console.error(`${LOG_PREFIX} Patch error in ${component}`, error);
          if (type === "before") {
            return args;
          }
          return args[args.length - 1];
        }
      });
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to register ${component} patch`, error);
    }
  }

  function registerUiPatches(PluginApi) {
    const { React, patch } = PluginApi;

    function SceneAlternateTitlesPanel({ sceneId }) {
      const [value, setValue] = React.useState("");
      const [loaded, setLoaded] = React.useState(false);
      const [saving, setSaving] = React.useState(false);
      const [message, setMessage] = React.useState("");

      React.useEffect(() => {
        let cancelled = false;
        setLoaded(false);
        fetchSceneAlternateTitles(sceneId)
          .then((loadedValue) => {
            if (!cancelled) {
              setValue(loadedValue);
              setLoaded(true);
              setMessage("");
            }
          })
          .catch((error) => {
            if (!cancelled) {
              console.warn(`${LOG_PREFIX} Failed to load alternate titles`, error);
              setLoaded(true);
            }
          });
        return () => {
          cancelled = true;
        };
      }, [sceneId]);

      const handleSave = async () => {
        setSaving(true);
        setMessage("");
        try {
          const serialized = serializeAliases(parseAliases(value));
          await saveSceneAlternateTitles(sceneId, serialized);
          setValue(serialized);
          setMessage("Alternate titles saved.");
        } catch (error) {
          console.error(`${LOG_PREFIX} Failed to save alternate titles`, error);
          setMessage(error.message || "Failed to save alternate titles.");
        } finally {
          setSaving(false);
        }
      };

      const aliases = parseAliases(value);
      const textValue = aliases.join("\n");

      return React.createElement(
        "div",
        { className: "san-alternate-titles san-scene-panel" },
        React.createElement(
          "label",
          {
            className: "san-alternate-titles__label",
            htmlFor: `san-alternate-titles-input-${sceneId}`,
          },
          "Alternate Titles"
        ),
        React.createElement(
          "span",
          { className: "san-alternate-titles__hint" },
          "One alternate name per line (e.g. English and Japanese titles)."
        ),
        React.createElement("textarea", {
          id: `san-alternate-titles-input-${sceneId}`,
          className: "san-alternate-titles__textarea",
          value: textValue,
          rows: Math.max(3, aliases.length + 1),
          disabled: !loaded || saving,
          onChange: (event) => {
            setValue(
              serializeAliases(event.currentTarget.value.split("\n"))
            );
            setMessage("");
          },
        }),
        React.createElement(
          "div",
          { className: "san-alternate-titles__actions" },
          React.createElement(
            "button",
            {
              type: "button",
              className: "san-alternate-titles__save",
              disabled: !loaded || saving,
              onClick: handleSave,
            },
            saving ? "Saving..." : "Save Alternate Titles"
          ),
          message
            ? React.createElement(
                "span",
                { className: "san-alternate-titles__status" },
                message
              )
            : null
        )
      );
    }

    // Vexxx does not expose SceneEditPanel / CustomFieldsInput on scenes.
    // Inject a self-contained editor into the scene tab area instead.
    safePatch(patch, "after", "ScenePage.TabContent", (props, result) => {
      const sceneId = props?.scene?.id;
      if (!sceneId) {
        return result;
      }

      return React.createElement(
        React.Fragment,
        null,
        React.createElement(SceneAlternateTitlesPanel, {
          sceneId: String(sceneId),
        }),
        result
      );
    });

  }

  function init() {
    registerSearchAugmentation();
    waitForPluginApi((PluginApi) => {
      registerUiPatches(PluginApi);
      loadSettings();
      console.info(`${LOG_PREFIX} Plugin loaded`);
    });
  }

  init();
})();
