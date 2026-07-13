(() => {
  const FIELD_KEY = "alternate_titles";
  const PLUGIN_ID = "scene-alternate-names";
  const MIN_GLOBAL_SEARCH_LENGTH = 2;
  const LOG_PREFIX = "[scene-alternate-names]";
  const PANEL_HOST_ID = "san-alternate-titles-host";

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
  let activeSceneId = null;
  let mountTimer = null;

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

  function getSceneIdFromPath(pathname) {
    const match = String(pathname || "").match(/^\/scenes\/(\d+)(?:\/|$)/);
    return match ? match[1] : null;
  }

  function removePanel() {
    const existing = document.getElementById(PANEL_HOST_ID);
    if (existing) {
      existing.remove();
    }
    activeSceneId = null;
  }

  function findScenePanelMountPoint() {
    const tabs = document.querySelector(".file-info-panel")?.closest(".tab-content")
      || document.querySelector(".tab-content");

    if (!tabs) {
      return null;
    }

    const stickyHeader = tabs.querySelector(".MuiTabs-root")?.closest(".MuiBox-root");
    if (stickyHeader?.parentElement === tabs) {
      return { parent: tabs, before: stickyHeader.nextSibling };
    }

    return { parent: tabs, before: tabs.firstChild };
  }

  function setPanelStatus(host, text) {
    const status = host.querySelector(".san-alternate-titles__status");
    if (!status) {
      return;
    }
    status.textContent = text || "";
  }

  function setPanelBusy(host, busy) {
    const textarea = host.querySelector("textarea");
    const button = host.querySelector("button");
    if (textarea) {
      textarea.disabled = busy;
    }
    if (button) {
      button.disabled = busy;
      button.textContent = busy ? "Saving..." : "Save Alternate Titles";
    }
  }

  async function populatePanel(host, sceneId) {
    setPanelBusy(host, true);
    setPanelStatus(host, "Loading...");
    try {
      const value = await fetchSceneAlternateTitles(sceneId);
      const textarea = host.querySelector("textarea");
      if (textarea) {
        textarea.value = parseAliases(value).join("\n");
      }
      setPanelStatus(host, "");
    } catch (error) {
      console.warn(`${LOG_PREFIX} Failed to load alternate titles`, error);
      setPanelStatus(host, "Failed to load alternate titles.");
    } finally {
      setPanelBusy(host, false);
    }
  }

  function buildPanel(sceneId) {
    const host = document.createElement("div");
    host.id = PANEL_HOST_ID;
    host.className = "san-alternate-titles san-scene-panel";
    host.dataset.sceneId = String(sceneId);

    const label = document.createElement("label");
    label.className = "san-alternate-titles__label";
    label.htmlFor = `san-alternate-titles-input-${sceneId}`;
    label.textContent = "Alternate Titles";

    const hint = document.createElement("span");
    hint.className = "san-alternate-titles__hint";
    hint.textContent =
      "One alternate name per line (e.g. English and Japanese titles).";

    const textarea = document.createElement("textarea");
    textarea.id = `san-alternate-titles-input-${sceneId}`;
    textarea.className = "san-alternate-titles__textarea";
    textarea.rows = 3;

    const actions = document.createElement("div");
    actions.className = "san-alternate-titles__actions";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "san-alternate-titles__save";
    button.textContent = "Save Alternate Titles";

    const status = document.createElement("span");
    status.className = "san-alternate-titles__status";

    button.addEventListener("click", async () => {
      setPanelBusy(host, true);
      setPanelStatus(host, "");
      try {
        const serialized = serializeAliases(textarea.value.split("\n"));
        await saveSceneAlternateTitles(sceneId, serialized);
        textarea.value = parseAliases(serialized).join("\n");
        setPanelStatus(host, "Alternate titles saved.");
      } catch (error) {
        console.error(`${LOG_PREFIX} Failed to save alternate titles`, error);
        setPanelStatus(host, error.message || "Failed to save alternate titles.");
      } finally {
        setPanelBusy(host, false);
      }
    });

    actions.appendChild(button);
    actions.appendChild(status);

    host.appendChild(label);
    host.appendChild(hint);
    host.appendChild(textarea);
    host.appendChild(actions);

    return host;
  }

  function mountPanel(sceneId) {
    if (!sceneId) {
      removePanel();
      return true;
    }

    if (activeSceneId === sceneId && document.getElementById(PANEL_HOST_ID)) {
      return true;
    }

    removePanel();

    const mountPoint = findScenePanelMountPoint();
    if (!mountPoint) {
      return false;
    }

    const host = buildPanel(sceneId);
    if (mountPoint.before) {
      mountPoint.parent.insertBefore(host, mountPoint.before);
    } else {
      mountPoint.parent.appendChild(host);
    }

    activeSceneId = sceneId;
    populatePanel(host, sceneId);
    return true;
  }

  function schedulePanelMount(sceneId) {
    if (mountTimer) {
      window.clearInterval(mountTimer);
      mountTimer = null;
    }

    if (!sceneId) {
      removePanel();
      return;
    }

    let attempts = 0;
    mountTimer = window.setInterval(() => {
      attempts += 1;
      if (mountPanel(sceneId) || attempts >= 40) {
        window.clearInterval(mountTimer);
        mountTimer = null;
      }
    }, 250);
  }

  function registerScenePageUi(PluginApi) {
    const handleLocation = (pathname) => {
      const sceneId = getSceneIdFromPath(pathname);
      schedulePanelMount(sceneId);
    };

    PluginApi.Event.addEventListener("stash:location", (event) => {
      const pathname = event?.detail?.data?.location?.pathname;
      handleLocation(pathname);
    });

    handleLocation(window.location.pathname);
  }

  function init() {
    registerSearchAugmentation();
    waitForPluginApi((PluginApi) => {
      registerScenePageUi(PluginApi);
      loadSettings();
      console.info(`${LOG_PREFIX} Plugin loaded (DOM UI)`);
    });
  }

  init();
})();
