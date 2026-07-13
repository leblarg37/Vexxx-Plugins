(() => {
  if (window.sceneAlternateNamesFetchInterceptor) {
    return;
  }

  const { fetch: originalFetch } = window;

  window.sceneAlternateNamesOriginalFetch = originalFetch;

  window.sceneAlternateNamesFetchInterceptor = {
    listeners: [],
    addListener(listener) {
      this.listeners.push(listener);
      return () => {
        this.listeners = this.listeners.filter((item) => item !== listener);
      };
    },
    async notify(requestInfo, response) {
      if (!this.listeners.length) {
        return response;
      }

      let nextResponse = response;
      for (const listener of this.listeners) {
        nextResponse = await listener(requestInfo, nextResponse);
      }
      return nextResponse;
    },
  };

  window.fetch = async (...args) => {
    const [resource, config] = args;

    if (config?.headers?.["X-SAN-Bypass"] === "1") {
      return originalFetch(...args);
    }

    const response = await originalFetch(...args);

    const contentType = response.headers.get("content-type");
    const isGraphql =
      typeof resource === "string" &&
      resource.includes("/graphql") &&
      contentType &&
      (contentType.includes("application/json") ||
        contentType.includes("application/graphql-response+json"));

    if (!isGraphql) {
      return response;
    }

    return window.sceneAlternateNamesFetchInterceptor.notify(
      { resource, config },
      response
    );
  };
})();
