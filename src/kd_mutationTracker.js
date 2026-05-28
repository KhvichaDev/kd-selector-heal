/**
 * This module manages the MutationObserver layer and cache namespaces.
 * To guarantee memory leak protection, it uses WeakRef wrappers for cached nodes,
 * implements periodic GC-safe cleanup sweeps, and batches mutations using
 * scoped subtree invalidations to prevent performance degradation.
 */

/**
 * Manages the mutation tracking state and active DOM observers.
 */
export class kd_MutationTracker {
  /**
   * Initializes the tracker with customizable debounce thresholds and
   * callbacks to invoke when a cache invalidation event is triggered.
   */
  constructor(kd_onInvalidateCallback, kd_debounceDelayMs = 150) {
    this.kd_onInvalidate = kd_onInvalidateCallback;
    this.kd_debounceDelay = kd_debounceDelayMs;
    this.kd_observer = null;
    this.kd_timeoutId = null;
    
    this.kd_handleMutationsDebounced = this.kd_handleMutationsDebounced.bind(this);
  }

  /**
   * Starts observing mutations on the specified document target.
   * It monitors children additions, attributes, and subtree updates.
   */
  kd_startObserving(kd_targetNode) {
    if (!kd_targetNode || this.kd_observer) {
      return;
    }

    this.kd_observer = new MutationObserver(this.kd_handleMutationsDebounced);
    this.kd_observer.observe(kd_targetNode, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "id", "role"]
    });
  }

  /**
   * Stops the active MutationObserver and clears any pending timeouts.
   */
  kd_stopObserving() {
    if (this.kd_observer) {
      this.kd_observer.disconnect();
      this.kd_observer = null;
    }
    if (this.kd_timeoutId) {
      clearTimeout(this.kd_timeoutId);
      this.kd_timeoutId = null;
    }
  }

  /**
   * Debounces the raw mutation stream and maps mutations to affected subtrees.
   * Instead of a full cache wipe, it collects target paths to execute
   * scoped invalidations, protecting performance.
   */
  kd_handleMutationsDebounced(kd_mutationsList) {
    if (this.kd_timeoutId) {
      clearTimeout(this.kd_timeoutId);
    }

    this.kd_timeoutId = setTimeout(() => {
      const kd_affectedSubtrees = new Set();
      let kd_structuralChange = false;

      for (const kd_mutation of kd_mutationsList) {
        if (kd_mutation.type === "childList" && (kd_mutation.addedNodes.length > 0 || kd_mutation.removedNodes.length > 0)) {
          kd_structuralChange = true;
          kd_affectedSubtrees.add(kd_mutation.target);
        } else if (kd_mutation.type === "attributes") {
          kd_structuralChange = true;
          kd_affectedSubtrees.add(kd_mutation.target);
        }
      }

      if (kd_structuralChange) {
        /**
         * Pass the set of affected DOM subtrees to the parent invalidation handler
         * to enable localized cache pruning.
         */
        this.kd_onInvalidate(kd_affectedSubtrees);
      }
    }, this.kd_debounceDelay);
  }
}

/**
 * A highly optimized cache namespace manager that isolates caches based on
 * origin, routes, and component context keys. Uses WeakRef wrappers for DOM nodes
 * and features a periodic cleanup sweep to prevent memory leaks in active SPAs.
 */
export class kd_ResilientCache {
  constructor(kd_namespace = "default") {
    this.kd_namespace = kd_namespace;
    this.kd_cacheStore = new Map();
    this.kd_lastSweep = Date.now();
    this.kd_sweepIntervalMs = 60000; // Run GC sweeps every 60 seconds
  }

  /**
   * Generates a unique key based on origin, route, and element ID.
   */
  kd_generateCacheKey(kd_elementId) {
    try {
      const kd_origin = window.location.origin;
      const kd_pathname = window.location.pathname;
      return `${this.kd_namespace}::${kd_origin}::${kd_pathname}::${kd_elementId}`;
    } catch (kd_err) {
      return `${this.kd_namespace}::headless::${kd_elementId}`;
    }
  }

  /**
   * Saves a successfully resolved DOM node reference using a WeakRef.
   */
  kd_set(kd_elementId, kd_elementNode, kd_score = 1.0) {
    const kd_key = this.kd_generateCacheKey(kd_elementId);
    
    this.kd_cacheStore.set(kd_key, {
      kd_nodeRef: new WeakRef(kd_elementNode),
      kd_score,
      kd_timestamp: Date.now()
    });

    /**
     * Trigger a periodic GC sweep check on additions.
     */
    this.kd_performPeriodicSweep();
  }

  /**
   * Retrieves a cached element reference if it is still active and connected.
   */
  kd_get(kd_elementId) {
    const kd_key = this.kd_generateCacheKey(kd_elementId);
    const kd_cached = this.kd_cacheStore.get(kd_key);

    if (!kd_cached) {
      return null;
    }

    const kd_element = kd_cached.kd_nodeRef.deref();

    if (!kd_element || !kd_element.isConnected) {
      this.kd_cacheStore.delete(kd_key);
      return null;
    }

    return {
      kd_node: kd_element,
      kd_score: kd_cached.kd_score,
      kd_timestamp: kd_cached.kd_timestamp
    };
  }

  /**
   * Localized Invalidation: Scans cached element references and invalidates
   * only those records whose nodes fall inside the mutated DOM subtrees.
   */
  kd_invalidateSubtrees(kd_affectedSubtrees) {
    if (!kd_affectedSubtrees || kd_affectedSubtrees.size === 0) {
      return;
    }

    for (const [kd_key, kd_cached] of this.kd_cacheStore.entries()) {
      const kd_element = kd_cached.kd_nodeRef.deref();

      if (!kd_element || !kd_element.isConnected) {
        this.kd_cacheStore.delete(kd_key);
        continue;
      }

      /**
       * Check if the cached element is a child or decendent of any mutated subtree.
       */
      for (const kd_subtree of kd_affectedSubtrees) {
        if (kd_subtree.contains(kd_element)) {
          this.kd_cacheStore.delete(kd_key);
          break;
        }
      }
    }
  }

  /**
   * Active GC Audit Sweep: Iterates through the entire cache store and deletes
   * keys where elements have been garbage collected or detached.
   */
  kd_performPeriodicSweep() {
    const kd_now = Date.now();
    if (kd_now - this.kd_lastSweep < this.kd_sweepIntervalMs) {
      return;
    }

    for (const [kd_key, kd_cached] of this.kd_cacheStore.entries()) {
      const kd_element = kd_cached.kd_nodeRef.deref();
      if (!kd_element || !kd_element.isConnected) {
        this.kd_cacheStore.delete(kd_key);
      }
    }

    this.kd_lastSweep = kd_now;
  }

  /**
   * Deletes a specific element reference from the cache.
   */
  kd_delete(kd_elementId) {
    const kd_key = this.kd_generateCacheKey(kd_elementId);
    this.kd_cacheStore.delete(kd_key);
  }

  /**
   * Clears all records within this cache namespace.
   */
  kd_clear() {
    this.kd_cacheStore.clear();
  }
}
