import { Pagefind } from "./coupled_search.js";

interface WorkerMessage {
  id: string;
  instanceId?: string;
  method: string;
  args: any[];
}

interface WorkerResponse {
  id: string;
  result?: any;
  error?: string;
}

// CUSTOM CHANGE START: one callback ID serves both lazy methods on a result.
type ResultCallbacks = Pick<PagefindSearchResult, "data" | "occurrenceExcerpts">;
let dataCallbacks: Map<string, ResultCallbacks> = new Map();
// CUSTOM CHANGE END
let instanceDataIds: Map<string, Set<string>> = new Map();
let instances: Map<string, Pagefind> = new Map();

// Defensive fallback if a message arrives without an instanceId
const DEFAULT_INSTANCE = "default";

const getInstance = (instanceId: string): Pagefind => {
  const instance = instances.get(instanceId);
  if (!instance) {
    throw new Error(`Pagefind instance "${instanceId}" not initialized`);
  }
  return instance;
};

const registerDataCallback = (
  instanceId: string,
  dataId: string,
  // CUSTOM CHANGE START: store both callbacks together for existing cleanup.
  callbacks: ResultCallbacks,
): void => {
  dataCallbacks.set(dataId, callbacks);
  // CUSTOM CHANGE END
  if (!instanceDataIds.has(instanceId)) {
    instanceDataIds.set(instanceId, new Set());
  }
  instanceDataIds.get(instanceId)!.add(dataId);
};

// CUSTOM CHANGE START: strip functions before posting search results to the main thread.
const serializeSearchResults = (
  results: PagefindIndexesSearchResults | null,
  instanceId: string,
  messageId: string,
) => {
  if (!results) return null;
  return {
    ...results,
    results: results.results.map(({ data, occurrenceExcerpts, ...result }, i) => {
      const dataId = `data_${messageId}_${i}`;
      registerDataCallback(instanceId, dataId, { data, occurrenceExcerpts });
      return { ...result, data: dataId };
    }),
  };
};
// CUSTOM CHANGE END

const handleMessage = async (
  message: WorkerMessage,
): Promise<WorkerResponse> => {
  const { id, method, args } = message;
  const instanceId = message.instanceId ?? DEFAULT_INSTANCE;

  try {
    switch (method) {
      case "init": {
        const [options] = args;
        instances.set(instanceId, new Pagefind(options));
        return { id, result: true };
      }

      case "options": {
        const pagefindInstance = getInstance(instanceId);
        const [options] = args;
        await pagefindInstance.options(options);
        return { id, result: true };
      }

      case "enterPlaygroundMode": {
        const pagefindInstance = getInstance(instanceId);
        await pagefindInstance.enterPlaygroundMode();
        return { id, result: true };
      }

      case "mergeIndex": {
        const pagefindInstance = getInstance(instanceId);
        const [indexPath, options] = args;
        await pagefindInstance.mergeIndex(indexPath, options);
        return { id, result: true };
      }

      case "search": {
        const pagefindInstance = getInstance(instanceId);
        const [term, options] = args;
        const results = await pagefindInstance.search(term, options);

        if (results && options && options.verbose) {
          results.search_environment = "webworker";
        }

        return { id, result: serializeSearchResults(results, instanceId, id) }; // CUSTOM CHANGE
      }

      case "debouncedSearch": {
        const pagefindInstance = getInstance(instanceId);
        const [term, options, debounceTimeoutMs] = args;
        const results = await pagefindInstance.debouncedSearch(
          term,
          options,
          debounceTimeoutMs,
        );

        if (results && options && options.verbose) {
          results.search_environment = "webworker";
        }

        return { id, result: serializeSearchResults(results, instanceId, id) }; // CUSTOM CHANGE
      }

      case "preload": {
        const pagefindInstance = getInstance(instanceId);
        const [term, options] = args;
        await pagefindInstance.preload(term, options);
        return { id, result: true };
      }

      case "filters": {
        const pagefindInstance = getInstance(instanceId);
        const result = await pagefindInstance.filters();
        return { id, result };
      }

      case "getData": {
        const [dataId] = args;
        const callback = dataCallbacks.get(dataId);
        if (!callback) { // CUSTOM CHANGE
          // Instance may have been destroyed while data() was in-flight
          return { id, result: null };
        }
        const data = await callback.data(); // CUSTOM CHANGE
        return { id, result: data };
      }

      // CUSTOM CHANGE START: fetch a single batch without returning the page fragment.
      case "getOccurrenceExcerpts": {
        const [dataId, options] = args;
        const callback = dataCallbacks.get(dataId);
        if (!callback) {
          throw new Error("Pagefind result is no longer available");
        }
        return { id, result: await callback.occurrenceExcerpts(options) };
      }
      // CUSTOM CHANGE END

      case "releaseData": {
        const [dataId] = args;
        dataCallbacks.delete(dataId);
        instanceDataIds.get(instanceId)?.delete(dataId);
        return { id, result: true };
      }

      case "destroy": {
        instances.delete(instanceId);
        const dataIds = instanceDataIds.get(instanceId);
        if (dataIds) {
          for (const dataId of dataIds) {
            dataCallbacks.delete(dataId);
          }
          instanceDataIds.delete(instanceId);
        }
        return { id, result: true };
      }

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  } catch (error) {
    return {
      id,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

self.addEventListener("message", async (event: MessageEvent) => {
  const message = event.data as WorkerMessage;
  const response = await handleMessage(message);
  self.postMessage(response);
});

export {};
