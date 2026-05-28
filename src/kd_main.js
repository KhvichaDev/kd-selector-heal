/**
 * This is the main entry point for the kd-selector-heal library.
 * It exposes the core kd_ResilientLocator class, wrapping candidate reduction,
 * confidence-weighted relationship scoring, shadow/iframe traversal, debounced mutations,
 * hydration-safe drift detection, stealth profiles, signature-based self-correcting error loops,
 * and a built-in performance profiler.
 * 
 * EXPLICIT LIMITATION:
 * Same-Origin Policies: Standard browser cross-origin constraints restrict access
 * to different-origin iframe subtrees (e.g., iframe.contentDocument throws security exceptions).
 * The engine gracefully handles and skips cross-origin boundaries, meaning traversal and
 * relationship clustering are restricted to same-origin contexts.
 */

import { kd_parseSelector } from "./kd_selectorParser.js";
import { kd_findCandidates } from "./kd_domNavigator.js";
import { kd_scoreNode } from "./kd_domScorer.js";
import { kd_ResilientCache, kd_MutationTracker } from "./kd_mutationTracker.js";
import { kd_learnElement } from "./kd_interactiveHealer.js";

/**
 * Generates a stable signature for a DOM node to identify it across virtual DOM re-renders.
 * Storing raw HTMLElements in reactive frameworks (React/Vue) is fragile because nodes
 * are constantly re-created. A structural signature based on tag name, class tokens,
 * text snippets, and lightweight parent context ensures stable identification while
 * minimizing collision risks for identical text-less elements.
 */
export function kd_getNodeSignature(kd_element) {
  if (!kd_element) {
    return "";
  }
  const kd_classes = Array.from(kd_element.classList).sort().join(".");
  const kd_textSnippet = (kd_element.innerText || kd_element.value || "").trim().substring(0, 15);
  
  /**
   * Collision Prevention: To prevent identical text-less buttons from colliding,
   * we append a lightweight structural parent tag context. This provides strong
   * deterministic stability without incurring heavy DOM tree traversal costs.
   */
  const kd_parentTag = kd_element.parentElement ? kd_element.parentElement.tagName.toUpperCase() : "ROOT";

  return `${kd_element.tagName}::${kd_classes}::${kd_textSnippet}::${kd_parentTag}`;
}

export class kd_ResilientLocator {
  /**
   * Initializes the locator engine with customizable performance options,
   * cache namespaces, stealth flags, and performance metric counters.
   */
  constructor(kd_options = {}) {
    this.kd_namespace = kd_options.kd_namespace || "default";
    this.kd_confidenceThreshold = kd_options.kd_confidenceThreshold !== undefined ? kd_options.kd_confidenceThreshold : 0.75;
    this.kd_driftWarningThreshold = kd_options.kd_driftWarningThreshold !== undefined ? kd_options.kd_driftWarningThreshold : 0.88;
    this.kd_enableDebug = !!kd_options.kd_enableDebug;
    this.kd_stealthMode = kd_options.kd_stealthMode !== undefined ? !!kd_options.kd_stealthMode : true;
    this.kd_mutationDebounceMs = kd_options.kd_mutationDebounceMs !== undefined ? kd_options.kd_mutationDebounceMs : 150;

    /**
     * Map to store registered expectations configurations for each element ID.
     */
    this.kd_registry = new Map();

    /**
     * Sibling relationships resolved in this component context.
     * Stored as { kd_id: { kd_node: HTMLElement, kd_confidence: number } }.
     */
    this.kd_resolvedNodes = {};

    /**
     * Store logs of the last scored run to support developer-facing explainability.
     */
    this.kd_explanationsLog = new Map();

    /**
     * Drift tracking database to analyze moving average trends.
     * Maps element ID -> array of last 5 confidence scores.
     */
    this.kd_confidenceTrends = new Map();

    /**
     * Session-based structural signatures blacklist for self-correcting error loops.
     * Maps element ID -> Set of string signatures.
     */
    this.kd_nodeBlacklists = new Map();

    /**
     * Map to track sequential recheck attempts to prevent infinite CPU loops on drift warnings.
     */
    this.kd_driftRecheckAttempts = new Map();

    /**
     * Registered callback to invoke when element fingerprint drift trend is confirmed.
     */
    this.kd_onDriftCallback = kd_options.kd_onDriftDetected || null;

    /**
     * 1. BUILT-IN PERFORMANCE PROFILER METRICS
     */
    this.kd_metrics = {
      kd_findCalls: 0,
      kd_cacheHits: 0,
      kd_mutationEvents: 0,
      kd_healingCycles: 0,
      kd_wrongSelections: 0,
      kd_wrongSelectionRate: 0,
      kd_totalLatencyMs: 0,
      kd_averageLatencyMs: 0
    };

    /**
     * Initialize our isolated namespace cache store.
     */
    this.kd_cache = new kd_ResilientCache(this.kd_namespace);

    /**
     * Configure our MutationObserver.
     */
    this.kd_mutationTracker = null;
    this.kd_initMutationTracking();
  }

  /**
   * Initializes the mutation observer tracker to watch document updates in
   * browser scopes.
   */
  kd_initMutationTracking() {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    this.kd_mutationTracker = new kd_MutationTracker((kd_affectedSubtrees) => {
      this.kd_metrics.kd_mutationEvents++;
      this.kd_cache.kd_invalidateSubtrees(kd_affectedSubtrees);
      this.kd_resolvedNodes = {};
      for (const kd_elementId of this.kd_registry.keys()) {
        const kd_cached = this.kd_cache.kd_get(kd_elementId);
        if (kd_cached) {
          this.kd_resolvedNodes[kd_elementId] = {
            kd_node: kd_cached.kd_node,
            kd_confidence: kd_cached.kd_score
          };
        }
      }
    }, this.kd_mutationDebounceMs);

    if (document.body) {
      this.kd_mutationTracker.kd_startObserving(document.body);
    } else {
      document.addEventListener("DOMContentLoaded", () => {
        if (document.body) {
          this.kd_mutationTracker.kd_startObserving(document.body);
        }
      });
    }
  }

  /**
   * Registers a single fingerprint schema or package.
   */
  kd_register(kd_config) {
    if (!kd_config) {
      return;
    }

    if (Array.isArray(kd_config)) {
      kd_config.forEach(kd_cfg => this.kd_register(kd_cfg));
      return;
    }

    if (kd_config.kd_schemaVersion !== undefined && Array.isArray(kd_config.kd_fingerprints)) {
      if (this.kd_enableDebug) {
        console.log(`%c[kd-selector-heal] Registering configuration package (Version: ${kd_config.kd_schemaVersion}, Generated At: ${kd_config.kd_generatedAt})`, "color: #007bff; font-weight: bold;");
      }
      kd_config.kd_fingerprints.forEach(kd_cfg => this.kd_register(kd_cfg));
      return;
    }

    if (!kd_config.kd_id) {
      console.error("Failed to register configuration: element 'kd_id' is missing.");
      return;
    }

    this.kd_registry.set(kd_config.kd_id, kd_config);

    if (this.kd_enableDebug) {
      console.log(`%c[kd-selector-heal] Registered fingerprint for ID: "${kd_config.kd_id}"`, "color: #28a745;");
    }
  }

  /**
   * Tracks and analyzes confidence trends using a hybrid trend detector:
   * 1. Moving average of last 5 lookups.
   * 2. Single lookup hard drops (sudden fall in confidence).
   */
  kd_trackDriftTrend(kd_elementId, kd_score) {
    if (!this.kd_confidenceTrends.has(kd_elementId)) {
      this.kd_confidenceTrends.set(kd_elementId, []);
    }

    const kd_history = this.kd_confidenceTrends.get(kd_elementId);
    kd_history.push(kd_score);

    if (kd_history.length > 5) {
      kd_history.shift();
    }

    const kd_sum = kd_history.reduce((kd_a, kd_b) => kd_a + kd_b, 0);
    const kd_movingAverage = kd_sum / kd_history.length;

    const kd_isMovingAverageDrift = kd_history.length >= 3 && kd_movingAverage < this.kd_driftWarningThreshold;
    const kd_isHardDrop = kd_score < 0.68;

    if (kd_isMovingAverageDrift || kd_isHardDrop) {
      console.warn(
        `[kd-resilient-locator] Fingerprint drift warning for "${kd_elementId}" [${kd_isHardDrop ? "HARD DROP" : "TREND DRIVEN"}]. Confidence is ${(kd_score * 100).toFixed(0)}% (Moving Average: ${(kd_movingAverage * 100).toFixed(0)}%). A re-bootstrap is recommended.`
      );
      
      if (this.kd_onDriftCallback) {
        try {
          this.kd_onDriftCallback({
            kd_id: kd_elementId,
            kd_confidence: kd_score,
            kd_movingAverage,
            kd_isHardDrop,
            kd_timestamp: Date.now()
          });
        } catch (kd_err) {
          /**
           * Catch callback errors.
           */
        }
      }
    }
  }

  /**
   * Resolves a registered element ID to a live DOM element at runtime.
   * It first checks the namespace cache and falls back to fast query selector matches.
   * If both fail, it triggers heuristic candidate reduction scoring with an
   * automatic deep dive fallback that includes hidden or zero-dimension elements
   * if no confident match is discovered in the active visible subtree.
   */
  async kd_find(kd_elementId) {
    const kd_startTime = Date.now();
    this.kd_metrics.kd_findCalls++;

    /**
     * Look up the element in the active namespace cache store.
     * If the element has been blacklisted due to a wrong selection report,
     * the cache namespace is cleared to force a fresh resolution.
     */
    const kd_cached = this.kd_cache.kd_get(kd_elementId);
    if (kd_cached) {
      const kd_blacklist = this.kd_nodeBlacklists.get(kd_elementId);
      const kd_sig = kd_getNodeSignature(kd_cached.kd_node);
      
      if (kd_blacklist && kd_blacklist.has(kd_sig)) {
        this.kd_cache.kd_delete(kd_elementId);
      } else {
        this.kd_metrics.kd_cacheHits++;
        this.kd_resolvedNodes[kd_elementId] = {
          kd_node: kd_cached.kd_node,
          kd_confidence: kd_cached.kd_score
        };
        
        /**
         * Clean up recheck attempts for this element once it is resolved
         * successfully with high confidence to prevent progressive memory leaks.
         */
        if (kd_cached.kd_score >= this.kd_driftWarningThreshold) {
          this.kd_driftRecheckAttempts.delete(kd_elementId);
        }
        
        const kd_latency = Date.now() - kd_startTime;
        this.kd_updateMetrics(kd_latency);
        return kd_cached.kd_node;
      }
    }

    const kd_config = this.kd_registry.get(kd_elementId);
    if (!kd_config) {
      throw new Error(`Element "${kd_elementId}" is not registered in the locator config.`);
    }

    /**
     * Execute a fast trial using the traditional query selectors first.
     * This avoids expensive DOM traversals when the selectors are still healthy.
     */
    const kd_selectors = kd_config.kd_selectors || [];
    for (const kd_selector of kd_selectors) {
      try {
        const kd_element = document.querySelector(kd_selector);
        if (kd_element && kd_element.isConnected) {
          const kd_blacklist = this.kd_nodeBlacklists.get(kd_elementId);
          const kd_sig = kd_getNodeSignature(kd_element);

          if (!kd_blacklist || !kd_blacklist.has(kd_sig)) {
            this.kd_cache.kd_set(kd_elementId, kd_element, 1.0);
            this.kd_resolvedNodes[kd_elementId] = {
              kd_node: kd_element,
              kd_confidence: 1.0
            };
            this.kd_driftRecheckAttempts.delete(kd_elementId);

            const kd_latency = Date.now() - kd_startTime;
            this.kd_updateMetrics(kd_latency);
            return kd_element;
          }
        }
      } catch (kd_err) {
        /**
         * Gracefully ignore errors from invalid selectors.
         */
      }
    }

    this.kd_metrics.kd_healingCycles++;
    
    /**
     * Execute the first search sweep focusing strictly on visible elements.
     * This keeps latency low and filters out hidden garbage elements.
     */
    let kd_element = await this.kd_executeSearch(kd_elementId, kd_config, false);
    
    /**
     * Fallback to a deep dive search if the first sweep yields no highly confident match.
     * This second sweep relaxes visibility checks to locate hidden spinners, dropdowns,
     * or dynamic inputs that are not currently active in the layout.
     */
    if (!kd_element) {
      if (this.kd_enableDebug) {
        console.log(`%c[kd-resilient-locator] Deep Dive Fallback triggered: scanning hidden and zero-dimension elements for "${kd_elementId}"`, "color: #ff9800; font-style: italic;");
      }
      kd_element = await this.kd_executeSearch(kd_elementId, kd_config, true);
    }

    const kd_latency = Date.now() - kd_startTime;
    this.kd_updateMetrics(kd_latency);
    return kd_element;
  }

  /**
   * Internal search helper that traverses the DOM and scores candidates.
   * Can be configured to bypass standard physical layout visibility checks
   * to locate hidden or unrendered dynamic nodes.
   */
  async kd_executeSearch(kd_elementId, kd_config, kd_includeHidden = false) {
    const kd_searchConfig = { ...kd_config, kd_includeHidden };
    let kd_candidates = kd_findCandidates(document, kd_searchConfig);

    const kd_blacklist = this.kd_nodeBlacklists.get(kd_elementId);
    if (kd_blacklist && kd_blacklist.size > 0) {
      kd_candidates = kd_candidates.filter(kd_c => !kd_blacklist.has(kd_getNodeSignature(kd_c)));
    }

    if (kd_candidates.length === 0) {
      return null;
    }

    /**
     * Map candidates to their heuristic base scores.
     * We pass the resolved relationship nodes context but enable the spatial check bypass
     * (fourth parameter true) to avoid layout thrashing and DOM paint invalidation loops
     * on all candidates, while keeping fast structural and tag-based heuristics.
     */
    const kd_baseScoredCandidates = kd_candidates.map(kd_cand => {
      const { kd_confidence } = kd_scoreNode(kd_cand, kd_config, this.kd_resolvedNodes, true);
      return { kd_node: kd_cand, kd_baseScore: kd_confidence };
    });

    /**
     * Sort candidates and keep only the top scoring ones for intensive relationship graph scoring.
     * We keep up to 10 candidates to ensure generic elements relying on spatial layout don't get pruned.
     */
    kd_baseScoredCandidates.sort((kd_a, kd_b) => kd_b.kd_baseScore - kd_a.kd_baseScore);
    const kd_prunedCandidates = kd_baseScoredCandidates.slice(0, 10);

    let kd_bestCandidate = null;
    let kd_highestScore = 0.0;
    let kd_bestReasons = [];
    const kd_allScoredDetails = [];

    kd_prunedCandidates.forEach(kd_candData => {
      const { kd_confidence, kd_reasons } = kd_scoreNode(kd_candData.kd_node, kd_config, this.kd_resolvedNodes);
      
      kd_allScoredDetails.push({
        kd_nodeSummary: `<${kd_candData.kd_node.tagName.toLowerCase()} class="${Array.from(kd_candData.kd_node.classList).join(" ")}">`,
        kd_confidence,
        kd_reasons
      });

      if (kd_confidence > kd_highestScore) {
        kd_highestScore = kd_confidence;
        kd_bestCandidate = kd_candData.kd_node;
        kd_bestReasons = kd_reasons;
      }
    });

    /**
     * Fallback to evaluate the remaining candidates if the pruned set
     * does not cross the confidence threshold.
     */
    if (kd_highestScore < this.kd_confidenceThreshold && kd_baseScoredCandidates.length > 10) {
      if (this.kd_enableDebug) {
        console.log(`%c[kd-resilient-locator] Pruning escape-hatch triggered: executing Full Scan Fallback for "${kd_elementId}"`, "color: #9c27b0; font-style: italic;");
      }
      
      const kd_remainingCandidates = kd_baseScoredCandidates.slice(10);
      kd_remainingCandidates.forEach(kd_candData => {
        const { kd_confidence, kd_reasons } = kd_scoreNode(kd_candData.kd_node, kd_config, this.kd_resolvedNodes);
        
        kd_allScoredDetails.push({
          kd_nodeSummary: `<${kd_candData.kd_node.tagName.toLowerCase()} class="${Array.from(kd_candData.kd_node.classList).join(" ")}">`,
          kd_confidence,
          kd_reasons
        });

        if (kd_confidence > kd_highestScore) {
          kd_highestScore = kd_confidence;
          kd_bestCandidate = kd_candData.kd_node;
          kd_bestReasons = kd_reasons;
        }
      });
    }

    /**
     * Log scoring trace explanations.
     */
    this.kd_explanationsLog.set(kd_elementId, {
      kd_id: kd_elementId,
      kd_found: !!kd_bestCandidate && kd_highestScore >= this.kd_confidenceThreshold,
      kd_confidence: kd_highestScore,
      kd_reasons: kd_bestReasons,
      kd_candidateCount: kd_candidates.length,
      kd_allEvaluated: kd_allScoredDetails,
      kd_timestamp: Date.now()
    });

    if (kd_bestCandidate && kd_highestScore >= this.kd_confidenceThreshold) {
      if (this.kd_enableDebug) {
        console.log(
          `%c[kd-resilient-locator] ✔ Automatically resolved element "${kd_elementId}"! (Confidence Score: ${(kd_highestScore * 100).toFixed(0)}%)`,
          "color: #28a745; font-weight: bold;"
        );
      }

      /**
       * If the matched element's confidence shows drift, trigger a background re-check
       * with a debounce delay to filter out temporary SPA hydration glitches.
       */
      if (kd_highestScore < this.kd_driftWarningThreshold) {
        const kd_attempts = this.kd_driftRecheckAttempts.get(kd_elementId) || 0;
        if (kd_attempts < 3) {
          this.kd_driftRecheckAttempts.set(kd_elementId, kd_attempts + 1);
          setTimeout(() => {
            this.kd_cache.kd_delete(kd_elementId);
            this.kd_find(kd_elementId).then(kd_reCheckedNode => {
              const kd_reCheckLog = this.kd_explanationsLog.get(kd_elementId);
              if (kd_reCheckLog && kd_reCheckLog.kd_confidence < this.kd_driftWarningThreshold) {
                this.kd_trackDriftTrend(kd_elementId, kd_reCheckLog.kd_confidence);
              }
            });
          }, 1000);
        } else {
          /**
           * Accept the drifted state without clearing cache further to prevent infinite CPU loop.
           */
          this.kd_driftRecheckAttempts.delete(kd_elementId);
          this.kd_trackDriftTrend(kd_elementId, kd_highestScore);
        }
      } else {
        this.kd_driftRecheckAttempts.delete(kd_elementId);
        this.kd_trackDriftTrend(kd_elementId, kd_highestScore);
      }

      this.kd_cache.kd_set(kd_elementId, kd_bestCandidate, kd_highestScore);
      this.kd_resolvedNodes[kd_elementId] = {
        kd_node: kd_bestCandidate,
        kd_confidence: kd_highestScore
      };

      return kd_bestCandidate;
    }

    return null;
  }

  /**
   * ACTIVE SELF-CORRECTING PIPELINE
   */
  async kd_reportIncorrectSelection(kd_elementId) {
    this.kd_metrics.kd_wrongSelections++;
    this.kd_metrics.kd_wrongSelectionRate = Number((this.kd_metrics.kd_wrongSelections / this.kd_metrics.kd_findCalls).toFixed(4));

    console.warn(`[kd-selector-heal] Incorrect selection reported for element: "${kd_elementId}". Activating self-correction recovery cycle.`);

    const kd_cached = this.kd_cache.kd_get(kd_elementId);
    let kd_offendingNode = null;
    
    if (kd_cached) {
      kd_offendingNode = kd_cached.kd_node;
    } else if (this.kd_resolvedNodes[kd_elementId]) {
      kd_offendingNode = this.kd_resolvedNodes[kd_elementId].kd_node;
    }

    if (kd_offendingNode) {
      const kd_sig = kd_getNodeSignature(kd_offendingNode);
      if (!this.kd_nodeBlacklists.has(kd_elementId)) {
        this.kd_nodeBlacklists.set(kd_elementId, new Set());
      }
      this.kd_nodeBlacklists.get(kd_elementId).add(kd_sig);
    }

    this.kd_cache.kd_delete(kd_elementId);
    delete this.kd_resolvedNodes[kd_elementId];
    this.kd_driftRecheckAttempts.delete(kd_elementId);

    return this.kd_find(kd_elementId);
  }

  /**
   * Resets any session-based blacklists. Ensures developers can easily roll back
   * incorrect selection reports to prevent feedback bias.
   */
  kd_resetBlacklist(kd_elementId = null) {
    if (kd_elementId) {
      this.kd_nodeBlacklists.delete(kd_elementId);
    } else {
      this.kd_nodeBlacklists.clear();
    }
  }

  /**
   * Updates performance monitoring metrics.
   */
  kd_updateMetrics(kd_latencyMs) {
    this.kd_metrics.kd_totalLatencyMs += kd_latencyMs;
    this.kd_metrics.kd_averageLatencyMs = Number((this.kd_metrics.kd_totalLatencyMs / this.kd_metrics.kd_findCalls).toFixed(2));
  }

  /**
   * Returns runtime metrics.
   */
  kd_getMetrics() {
    return { ...this.kd_metrics };
  }

  /**
   * Returns a detailed explainability log.
   */
  kd_explain(kd_elementId, kd_options = {}) {
    const kd_log = this.kd_explanationsLog.get(kd_elementId);
    if (!kd_log) {
      return {
        kd_id: kd_elementId,
        kd_found: false,
        kd_confidence: 0.0,
        kd_candidateCount: 0,
        kd_reasons: ["No score trace available. Execute `kd_find()` first."]
      };
    }

    if (kd_options.includeRejected) {
      return kd_log;
    }

    return {
      kd_id: kd_log.kd_id,
      kd_found: kd_log.kd_found,
      kd_confidence: kd_log.kd_confidence,
      kd_candidateCount: kd_log.kd_candidateCount,
      kd_reasons: kd_log.kd_reasons,
      kd_timestamp: kd_log.kd_timestamp
    };
  }

  /**
   * A developmental helper that learns the complete fingerprint configuration.
   */
  kd_learn(kd_elementId, kd_element, kd_oldSelector = "") {
    if (!kd_element) {
      return null;
    }

    const kd_config = kd_learnElement(kd_elementId, kd_element, kd_oldSelector);
    if (kd_config) {
      this.kd_register(kd_config);
      return kd_config;
    }
    
    return null;
  }

  /**
   * Destroys active observers and clears cached references to prevent leaks.
   */
  kd_destroy() {
    if (this.kd_mutationTracker) {
      this.kd_mutationTracker.kd_stopObserving();
    }
    this.kd_cache.kd_clear();
    this.kd_resolvedNodes = {};
    this.kd_confidenceTrends.clear();
    this.kd_nodeBlacklists.clear();
    this.kd_driftRecheckAttempts.clear();
  }
}
