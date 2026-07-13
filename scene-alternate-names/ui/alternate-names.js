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

  function parseAliases(value) {
    if (value === null || value === undefined || value === "") {
      return [];
    }
    return String(value)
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

  function stripManagedField(values) {
    if (!values || typeof values !== "object") {
      return {};
    }
    const copy = { ...values };
    delete copy[FIELD_KEY];
    return copy;
  }

  function getAliasesFromValues(values) {
    if (!values || typeof values !== "object") {
      return "";
    }
    return values[FIELD_KEY] ?? "";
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
          return handler(...args);
        } catch (error) {
          console.error(`${LOG_PREFIX} Patch error in ${component}`, error);
          return args[args.length - 1];
        }
      });
    } catch (error) {
      console.error(`${LOG_PREFIX} Failed to register ${component} patch`, error);
    }
  }

  function registerUiPatches(PluginApi) {
    const { React, patch } = PluginApi;

    function AlternateTitlesEditor({ value, onChange }) {
      const aliases = parseAliases(value);
      const textValue = aliases.join("\n");

      return React.createElement(
        "div",
        { className: "san-alternate-titles" },
        React.createElement(
          "label",
          {
            className: "san-alternate-titles__label",
            htmlFor: "san-alternate-titles-input",
          },
          "Alternate Titles"
        ),
        React.createElement(
          "span",
          { className: "san-alternate-titles__hint" },
          "One alternate name per line (e.g. English and Japanese titles)."
        ),
        React.createElement("textarea", {
          id: "san-alternate-titles-input",
          className: "san-alternate-titles__textarea",
          value: textValue,
          rows: Math.max(3, aliases.length + 1),
          onChange: (event) => {
            onChange(serializeAliases(event.currentTarget.value.split("\n")));
          },
        })
      );
    }

    function AlternateTitlesDisplay({ aliases }) {
      if (!aliases.length) {
        return null;
      }

      return React.createElement(
        "div",
        { className: "san-alternate-titles__display" },
        React.createElement(
          "div",
          { className: "san-alternate-titles__display-title" },
          "Alternate Titles"
        ),
        React.createElement(
          "ul",
          { className: "san-alternate-titles__list" },
          aliases.map((alias) =>
            React.createElement(
              "li",
              { key: alias, className: "san-alternate-titles__list-item" },
              alias
            )
          )
        )
      );
    }

    safePatch(patch, "before", "CustomFieldsInput", (props) => {
      const values = props?.values ?? {};
      return [
        {
          ...props,
          values: stripManagedField(values),
        },
      ];
    });

    safePatch(patch, "after", "CustomFieldsInput", (props, result) => {
      const values = props?.values ?? {};
      const onChange = props?.onChange;
      if (typeof onChange !== "function") {
        return result;
      }

      const currentValue = getAliasesFromValues(values);

      const handleAlternateChange = (serialized) => {
        const nextValues = { ...values };
        if (serialized) {
          nextValues[FIELD_KEY] = serialized;
        } else {
          delete nextValues[FIELD_KEY];
        }
        onChange(nextValues);
      };

      return React.createElement(
        React.Fragment,
        null,
        React.createElement(AlternateTitlesEditor, {
          value: currentValue,
          onChange: handleAlternateChange,
        }),
        result
      );
    });

    safePatch(patch, "before", "CustomFields", (props) => {
      const values = props?.values ?? {};
      return [
        {
          ...props,
          values: stripManagedField(values),
        },
      ];
    });

    safePatch(patch, "after", "CustomFields", (props, result) => {
      const values = props?.values ?? {};
      const aliases = parseAliases(getAliasesFromValues(values));
      if (!aliases.length) {
        return result;
      }

      return React.createElement(
        React.Fragment,
        null,
        React.createElement(AlternateTitlesDisplay, { aliases }),
        result
      );
    });

    safePatch(patch, "after", "SceneCard.Details", (props, result) => {
      if (!settingsCache.showOnCards) {
        return result;
      }

      const scene = props?.scene;
      const aliases = parseAliases(scene?.custom_fields?.[FIELD_KEY]);
      if (!aliases.length) {
        return result;
      }

      return React.createElement(
        React.Fragment,
        null,
        result,
        React.createElement(
          "span",
          {
            className: "san-alternate-titles__card-subtitle",
            title: aliases.join("\n"),
          },
          aliases[0]
        )
      );
    });

    safePatch(patch, "after", "SceneFileInfoPanel", (props, result) => {
      const aliases = parseAliases(props?.scene?.custom_fields?.[FIELD_KEY]);
      if (!aliases.length) {
        return result;
      }

      return React.createElement(
        React.Fragment,
        null,
        React.createElement(AlternateTitlesDisplay, { aliases }),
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
