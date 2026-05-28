// Unified kd-selector-heal & Developer Sandbox (Version 1.5 - Chrome Extension Edition)
(function() {
  /**
   * Extractor helper to parse keywords.
   */
  function kd_extractKeywords(kd_inputString) {
    if (!kd_inputString) return [];
    const kd_rawTokens = kd_inputString
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .split(/[^a-zA-Z0-9]+/)
      .map(kd_token => kd_token.toLowerCase().trim())
      .filter(kd_token => kd_token.length > 1);

    const kd_noiseWords = new Set([
      "btn", "button", "div", "span", "class", "wrapper", "container",
      "input", "field", "mat", "ng", "react", "vue", "js", "css"
    ]);

    return Array.from(new Set(kd_rawTokens)).filter(
      kd_token => !kd_noiseWords.has(kd_token) && isNaN(Number(kd_token))
    );
  }

  /**
   * Parser helper for selectors.
   */
  function kd_parseSelector(kd_selectorString) {
    if (!kd_selectorString || typeof kd_selectorString !== "string") return null;
    const kd_normalized = kd_selectorString.trim().replace(/\s+/g, " ");

    /**
     * We parse the selector using a character-by-character scanner to partition
     * compound selectors by structural combinators. This avoids splitting on
     * combinator characters or spaces that appear inside attribute brackets
     * or string quotes, preventing layout mismatches.
     */
    const kd_segments = [];
    let kd_currentSegment = "";
    let kd_inBrackets = 0;
    let kd_inQuote = null;

    for (let kd_i = 0; kd_i < kd_normalized.length; kd_i++) {
      const kd_char = kd_normalized[kd_i];

      if (kd_inQuote) {
        if (kd_char === kd_inQuote) {
          if (kd_i > 0 && kd_normalized[kd_i - 1] !== "\\") {
            kd_inQuote = null;
          }
        }
        kd_currentSegment += kd_char;
      } else if (kd_char === '"' || kd_char === "'") {
        kd_inQuote = kd_char;
        kd_currentSegment += kd_char;
      } else if (kd_char === "[") {
        kd_inBrackets++;
        kd_currentSegment += kd_char;
      } else if (kd_char === "]") {
        if (kd_inBrackets > 0) {
          kd_inBrackets--;
        }
        kd_currentSegment += kd_char;
      } else if (kd_inBrackets === 0 && (kd_char === " " || kd_char === ">" || kd_char === "+" || kd_char === "~")) {
        if (kd_currentSegment.trim()) {
          kd_segments.push(kd_currentSegment.trim());
        }
        kd_currentSegment = "";
      } else {
        kd_currentSegment += kd_char;
      }
    }

    if (kd_currentSegment.trim()) {
      kd_segments.push(kd_currentSegment.trim());
    }

    if (kd_segments.length === 0) return null;

    const kd_targetSegment = kd_segments[kd_segments.length - 1];

    let kd_tagName = "";
    const kd_classes = [];
    const kd_ids = [];
    const kd_attributes = [];
    const kd_pseudos = [];

    /**
     * We use specialized regular expressions to match tag names, classes,
     * IDs, attributes, and pseudo-classes. To prevent false positives, we
     * process classes and IDs on a cleaned version of the segment that has
     * had all attribute blocks and pseudo-classes stripped away. We also support
     * unescaping colons for modern CSS utilities like Tailwind CSS.
     */
    const kd_tagRegex = /^[a-zA-Z0-9\-_*]+/g;
    const kd_classRegex = /\.((?:[a-zA-Z0-9\-_]|\\:)+)/g;
    const kd_idRegex = /#([a-zA-Z0-9\-_+]+)/g;
    const kd_attrRegex = /\[([a-zA-Z0-9\-_]+)(?:[\^*$~|]?=[\'"]?([^\'"]+?)[\'"]?)?\]/g;
    const kd_pseudoRegex = /:([a-zA-Z0-9\-_:]+)(?:\([^\)]+\))?/g;

    const kd_tagMatch = kd_targetSegment.match(kd_tagRegex);
    if (kd_tagMatch && kd_tagMatch[0] !== "*") {
      kd_tagName = kd_tagMatch[0].toUpperCase();
    }

    let kd_match;
    while ((kd_match = kd_attrRegex.exec(kd_targetSegment)) !== null) {
      kd_attributes.push({
        kd_name: kd_match[1],
        kd_value: kd_match[2] || ""
      });
    }

    let kd_cleanedSegment = kd_targetSegment.replace(kd_attrRegex, "");

    while ((kd_match = kd_pseudoRegex.exec(kd_cleanedSegment)) !== null) {
      kd_pseudos.push(kd_match[1]);
    }

    kd_cleanedSegment = kd_cleanedSegment.replace(kd_pseudoRegex, "");

    while ((kd_match = kd_classRegex.exec(kd_cleanedSegment)) !== null) {
      kd_classes.push(kd_match[1].replace(/\\:/g, ":"));
    }

    while ((kd_match = kd_idRegex.exec(kd_cleanedSegment)) !== null) {
      kd_ids.push(kd_match[1]);
    }

    const kd_lastIndex = kd_normalized.lastIndexOf(kd_targetSegment);
    let kd_parentContainerSelector = "";
    if (kd_lastIndex > 0) {
      kd_parentContainerSelector = kd_normalized.substring(0, kd_lastIndex).trim();
      kd_parentContainerSelector = kd_parentContainerSelector.replace(/[\s+~>]+$/, "").trim();
    }

    const kd_rawKeywordSources = [...kd_classes, ...kd_ids].join(" ");
    const kd_keywords = kd_extractKeywords(kd_rawKeywordSources);

    return {
      kd_tagName,
      kd_classes,
      kd_ids,
      kd_attributes,
      kd_pseudos,
      kd_keywords,
      kd_parentContainerSelector
    };
  }

  /**
   * Resolves a query selector by recursively penetrating active Shadow DOM subtrees.
   */
  function kd_querySelectorShadow(kd_root, kd_selector) {
    if (!kd_root || !kd_selector) return null;
    try {
      const kd_found = kd_root.querySelector(kd_selector);
      if (kd_found) return kd_found;
    } catch (kd_err) {}

    /**
     * Instead of executing a heavy recursive querySelectorAll("*") scan which
     * causes quadratic CPU overhead and massive NodeList allocations in large DOM trees,
     * we perform a targeted stack-based tree traversal. This visits each node exactly once
     * and recursively searches only the discovered shadow roots. We also skip non-visual
     * element subtrees like scripts, templates, and styles to optimize traversal latency.
     */
    const kd_stack = [kd_root];
    while (kd_stack.length > 0) {
      const kd_current = kd_stack.pop();
      if (!kd_current) continue;

      if (kd_current !== kd_root && kd_current.shadowRoot) {
        const kd_foundInShadow = kd_querySelectorShadow(kd_current.shadowRoot, kd_selector);
        if (kd_foundInShadow) return kd_foundInShadow;
      }

      if (kd_current.lastElementChild !== undefined) {
        let kd_child = kd_current.lastElementChild;
        while (kd_child) {
          const kd_tag = kd_child.tagName.toUpperCase();
          if (!["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "HEAD", "SVG"].includes(kd_tag)) {
            kd_stack.push(kd_child);
          }
          kd_child = kd_child.previousElementSibling;
        }
      }
    }
    return null;
  }

  /**
   * DOM visibility checker. Enforces strict physical rendering criteria.
   */
  function kd_isElementVisible(kd_element) {
    if (!kd_element || kd_element.nodeType !== Node.ELEMENT_NODE) return false;
    if (kd_element.offsetWidth === 0 && kd_element.offsetHeight === 0) return false;
    try {
      const kd_style = window.getComputedStyle(kd_element);
      if (kd_style.display === "none" || kd_style.visibility === "hidden" || kd_style.opacity === "0") {
        return false;
      }
    } catch (kd_err) {
      return true;
    }
    return true;
  }

  /**
   * Traverses DOM, including Shadow roots.
   */
  function kd_traverseSubtree(kd_root, kd_expectations, kd_results = [], kd_includeHidden = false) {
    if (!kd_root) return kd_results;
    const kd_tagName = (kd_expectations.kd_tagName || "").toUpperCase();

    if (kd_root.nodeType === Node.ELEMENT_NODE) {
      const kd_element = kd_root;
      const kd_elTag = kd_element.tagName.toUpperCase();

      /**
       * We avoid traversing children of scripts, styles, templates, metadata,
       * or SVG roots. These elements cannot contain visual target candidates,
       * so skipping them avoids call stack overhead and prevents UI freezing.
       */
      const kd_shouldSkipChildren = ["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT", "HEAD", "SVG"].includes(kd_elTag);

      if (kd_includeHidden || kd_isElementVisible(kd_element)) {
        let kd_isMatch = false;

        if (kd_tagName) {
          if (kd_isTagMatch(kd_elTag, kd_tagName)) {
            kd_isMatch = true;
          } else if (kd_tagName === "BUTTON" && (kd_elTag === "A" || kd_elTag === "DIV") && kd_element.getAttribute("role") === "button") {
            kd_isMatch = true;
          }
        } else {
          if (["DIV", "SPAN", "BUTTON", "A", "INPUT", "TEXTAREA"].includes(kd_elTag) && 
              (kd_element.classList.length > 0 || kd_element.id)) {
            kd_isMatch = true;
          }
        }

        if (kd_isMatch) {
          kd_results.push(kd_element);
        }
      }

      if (kd_shouldSkipChildren) {
        return kd_results;
      }

      if (kd_element.shadowRoot) {
        kd_traverseSubtree(kd_element.shadowRoot, kd_expectations, kd_results, kd_includeHidden);
      }

      if (kd_element.tagName === "IFRAME") {
        try {
          const kd_iframeDoc = kd_element.contentDocument || kd_element.contentWindow.document;
          if (kd_iframeDoc) {
            kd_traverseSubtree(kd_iframeDoc.body, kd_expectations, kd_results, kd_includeHidden);
          }
        } catch (kd_err) {}
      }
    }

    let kd_child = kd_root.firstChild;
    while (kd_child) {
      kd_traverseSubtree(kd_child, kd_expectations, kd_results, kd_includeHidden);
      kd_child = kd_child.nextSibling;
    }
    return kd_results;
  }

  /**
   * Binds candidates searches. Supports Shadow DOM parent containers resolution.
   */
  function kd_findCandidates(kd_documentContext, kd_config) {
    if (!kd_documentContext || !kd_config) return [];
    const { kd_expectations = {}, kd_relations = {}, kd_includeHidden = false } = kd_config;
    let kd_searchRoot = kd_documentContext.body || kd_documentContext;

    if (kd_relations.kd_parentContainerSelector) {
      try {
        const kd_container = kd_querySelectorShadow(kd_documentContext, kd_relations.kd_parentContainerSelector);
        if (kd_container) {
          kd_searchRoot = kd_container;
        } else {
          /**
           * Fallback to the entire document context if the parent container is not found.
           * This prevents selector healing from failing entirely when dynamic parent structures shift.
           */
          kd_searchRoot = kd_documentContext.body || kd_documentContext;
        }
      } catch (kd_err) {
        kd_searchRoot = kd_documentContext.body || kd_documentContext;
      }
    }

    const kd_rawCandidates = kd_traverseSubtree(kd_searchRoot, kd_expectations, [], kd_includeHidden);
    return Array.from(new Set(kd_rawCandidates));
  }

  /**
   * String similarity calculator.
   */
  function kd_calculateStringSimilarity(kd_str1, kd_str2) {
    const kd_s1Full = (kd_str1 || "").toLowerCase().trim();
    const kd_s2Full = (kd_str2 || "").toLowerCase().trim();

    if (kd_s1Full === kd_s2Full) return 1.0;
    if (!kd_s1Full || !kd_s2Full) return 0.0;

    const kd_maxLen = 250;
    if (kd_s1Full.length > kd_maxLen || kd_s2Full.length > kd_maxLen) {
      if (kd_s1Full.includes(kd_s2Full) || kd_s2Full.includes(kd_s1Full)) {
        return 0.9;
      }
    }

    const kd_s1 = kd_s1Full.substring(0, kd_maxLen);
    const kd_s2 = kd_s2Full.substring(0, kd_maxLen);
    const kd_costs = [];
    for (let kd_i = 0; kd_i <= kd_s1.length; kd_i++) {
      let kd_lastValue = kd_i;
      for (let kd_j = 0; kd_j <= kd_s2.length; kd_j++) {
        if (kd_i === 0) {
          kd_costs[kd_j] = kd_j;
        } else {
          if (kd_j > 0) {
            let kd_newValue = kd_costs[kd_j - 1];
            if (kd_s1.charAt(kd_i - 1) !== kd_s2.charAt(kd_j - 1)) {
              kd_newValue = Math.min(Math.min(kd_newValue, kd_lastValue), kd_costs[kd_j]) + 1;
            }
            kd_costs[kd_j - 1] = kd_lastValue;
            kd_lastValue = kd_newValue;
          }
        }
      }
      if (kd_i > 0) kd_costs[kd_s2.length] = kd_lastValue;
    }
    const kd_maxLength = Math.max(kd_s1.length, kd_s2.length);
    return (kd_maxLength - kd_costs[kd_s2.length]) / kd_maxLength;
  }

  /**
   * Evaluates whether a class list contains predominantly obfuscated or hashed
   * class names. To remain resilient, we ignore standard utility abbreviations,
   * framework helpers, and structured layout styles that may lack vowels or contain
   * digits, focusing the classification on truly random or minified strings.
   */
  function kd_isObfuscated(kd_classes) {
    if (!kd_classes || kd_classes.length === 0) return false;
    let kd_obfuscatedCount = 0;
    let kd_evaluatedCount = 0;
    kd_classes.forEach(kd_cls => {
      const kd_isFramework = /ng-tns-|ng-star-inserted|_ngcontent-|css-|[0-9]{5,}|^ng-/.test(kd_cls);
      if (kd_isFramework) {
        kd_obfuscatedCount++;
        kd_evaluatedCount++;
        return;
      }

      /**
       * Tailwind utility classes with custom values like bg-[#7c3aed], grid-cols-[1fr_auto],
       * or md:hover:focus:p-[12px] contain brackets and colons. We ignore these classes
       * from obfuscation heuristics to prevent disabling keyword matches.
       */
      const kd_isTailwindOrUtility = /[:\[\]#]/.test(kd_cls);
      if (kd_isTailwindOrUtility) {
        return;
      }

      const kd_hasNumbers = /[0-9]/.test(kd_cls);
      const kd_hasLetters = /[a-zA-Z]/.test(kd_cls);
      const kd_hasVowels = /[aeiouAEIOU]/.test(kd_cls);

      const kd_commonShortClasses = /^(btn|col|row|nav|svg|img|app|txt|err|bg|top|red|tab|idx|sub|url|ico|doc|pdf|xml|js|css|dom|api|id|db|ui|ux|h[1-6]|div|span|a|li|ul|ol|p-[0-9]+|m-[0-9]+|g-[0-9]+|w-[0-9a-zA-Z/]+|h-[0-9a-zA-Z]+)$/i;

      if (kd_commonShortClasses.test(kd_cls)) {
        return;
      }

      kd_evaluatedCount++;

      const kd_isShortMinified = kd_cls.length <= 2 && kd_hasLetters;
      const kd_isMixedHash = kd_hasNumbers && kd_hasLetters && !/^[a-zA-Z]+[-_][0-9]+$/.test(kd_cls);
      
      /**
       * Vowelless strings are only flagged as hashes if they do not contain hyphens
       * or underscores, and contain at least one digit or uppercase letter. This
       * prevents human-written vowelless abbreviations from being misclassified.
       */
      const kd_isNoVowelHash = !kd_hasVowels && 
                               kd_cls.length >= 4 && 
                               !kd_cls.includes("-") && 
                               !kd_cls.includes("_") && 
                               (/[0-9]/.test(kd_cls) || /[A-Z]/.test(kd_cls));

      if (kd_isShortMinified || kd_isMixedHash || kd_isNoVowelHash) {
        kd_obfuscatedCount++;
      }
    });

    if (kd_evaluatedCount === 0) {
      return false;
    }

    return kd_obfuscatedCount / kd_evaluatedCount > 0.5;
  }

  function kd_scoreSvgStructure(kd_candidateSvg, kd_expectedSvgConfig) {
    if (!kd_candidateSvg || !kd_expectedSvgConfig) return 0.0;
    let kd_score = 0.0;
    const kd_pathCount = kd_candidateSvg.querySelectorAll("path").length;
    const kd_viewBox = kd_candidateSvg.getAttribute("viewBox") || "";

    if (kd_pathCount === kd_expectedSvgConfig.kd_svgPathCount) {
      kd_score += 0.6;
    } else if (Math.abs(kd_pathCount - kd_expectedSvgConfig.kd_svgPathCount) <= 1) {
      kd_score += 0.3;
    }

    if (kd_viewBox === kd_expectedSvgConfig.kd_svgViewBox) {
      kd_score += 0.4;
    } else if (kd_viewBox && kd_expectedSvgConfig.kd_svgViewBox) {
      const kd_candRatio = kd_viewBox.split(" ").slice(2).map(Number);
      const kd_expRatio = kd_expectedSvgConfig.kd_svgViewBox.split(" ").slice(2).map(Number);
      
      /**
       * Ensure that the height values are greater than zero to prevent division by zero
       * which yields Infinity and causes incorrect structure matching evaluations.
       */
      if (kd_candRatio[0] && kd_candRatio[1] > 0 && kd_expRatio[0] && kd_expRatio[1] > 0) {
        if (kd_candRatio[0] / kd_candRatio[1] === kd_expRatio[0] / kd_expRatio[1]) {
          kd_score += 0.3;
        }
      }
    }
    return kd_score;
  }

  function kd_scoreNode(kd_node, kd_config, kd_resolvedSiblingsOrAnchors = null, kd_skipSpatial = false) {
    if (!kd_node || !kd_config) return { kd_confidence: 0.0, kd_reasons: [] };
    const { kd_expectations = {}, kd_layout = {}, kd_iconExpectations = {}, kd_relations = {} } = kd_config;
    let kd_scoreAccumulator = 0.0;
    
    let kd_resolvedSiblings = {};
    let kd_anchors = null;

    if (kd_resolvedSiblingsOrAnchors instanceof Map) {
      kd_anchors = kd_resolvedSiblingsOrAnchors;
    } else if (kd_resolvedSiblingsOrAnchors && typeof kd_resolvedSiblingsOrAnchors === "object") {
      kd_resolvedSiblings = kd_resolvedSiblingsOrAnchors;
      /**
       * Convert resolved siblings dictionary to Map of anchors.
       * This activates the ancestor anchor wrapping boost and proximity heuristics
       * when using the core library in production.
       */
      kd_anchors = new Map();
      Object.keys(kd_resolvedSiblings).forEach(kd_sibId => {
        const kd_sibData = kd_resolvedSiblings[kd_sibId];
        if (kd_sibData && kd_sibData.kd_node) {
          kd_anchors.set(kd_sibId, kd_sibData.kd_node);
        }
      });
    }
    
    let kd_tagMultiplier = 1.0;
    let kd_customTagBonus = 0.0;
    if (kd_expectations.kd_tagName) {
      if (kd_node.tagName !== kd_expectations.kd_tagName) {
        const kd_isButtonShift = (kd_node.tagName === "A" || kd_node.tagName === "DIV" || kd_node.tagName === "SPAN") && kd_expectations.kd_tagName === "BUTTON";
        if (kd_isButtonShift) {
          kd_tagMultiplier = 0.5;
        } else {
          return { kd_confidence: 0.0, kd_reasons: [] };
        }
      } else {
        if (kd_expectations.kd_tagName.includes("-")) {
          kd_customTagBonus = 0.40;
        }
      }
    }

    /**
     * Adaptive Heuristic Weighting System.
     * Dynamically adjusts weights based on obfuscation states, semantic uniqueness,
     * and present/absent expectation fields to prevent structural brittleness.
     */
    let kd_weightTag = 0.20;
    let kd_weightText = 0.30;
    let kd_weightAttributes = 0.25;
    let kd_weightIcon = 0.15;
    let kd_weightLayout = 0.10;

    const kd_candidateClasses = Array.from(kd_node.classList);
    const kd_classesObfuscated = kd_isObfuscated(kd_candidateClasses);

    let kd_useKeywords = true;
    if (kd_classesObfuscated) {
      kd_useKeywords = false;
    }

    const kd_ariaLabel = kd_node.getAttribute("aria-label") || "";
    const kd_role = kd_node.getAttribute("role") || "";
    let kd_hasPerfectAriaLabel = false;

    if (kd_expectations.kd_ariaLabel && kd_ariaLabel) {
      const kd_ariaSim = kd_calculateStringSimilarity(kd_ariaLabel, kd_expectations.kd_ariaLabel);
      if (kd_ariaSim > 0.95) {
        kd_hasPerfectAriaLabel = true;
      }
    }

    if (kd_hasPerfectAriaLabel) {
      kd_weightAttributes = 0.55;
      kd_weightTag = 0.20;
      kd_weightText = 0.12;
      kd_weightIcon = 0.03;
      kd_weightLayout = 0.10;
    } else {
      if (!kd_expectations.kd_innerText) {
        kd_weightAttributes += 0.10;
        kd_weightTag += 0.05;
        kd_weightLayout += 0.15;
        kd_weightText = 0.0;
      }
      if (!kd_iconExpectations.kd_hasSvg) {
        kd_weightAttributes += 0.05;
        kd_weightTag += 0.02;
        kd_weightLayout += 0.08;
        kd_weightIcon = 0.0;
      }
    }

    if (kd_skipSpatial) {
      const kd_redistributed = kd_weightLayout;
      kd_weightTag += kd_redistributed * 0.3;
      if (kd_weightText > 0) {
        kd_weightText += kd_redistributed * 0.3;
        kd_weightAttributes += kd_redistributed * 0.4;
      } else {
        kd_weightAttributes += kd_redistributed * 0.7;
      }
      kd_weightLayout = 0.0;
    }

    kd_scoreAccumulator += kd_weightTag * kd_tagMultiplier;
    kd_scoreAccumulator += kd_customTagBonus;

    if (kd_expectations.kd_innerText && kd_weightText > 0) {
      const kd_candidateText = kd_node.innerText || kd_node.value || "";
      const kd_textSim = kd_calculateStringSimilarity(kd_candidateText, kd_expectations.kd_innerText);
      kd_scoreAccumulator += kd_weightText * kd_textSim;
    }

    let kd_attrMatches = 0;
    let kd_attrTotal = 0;

    if (kd_expectations.kd_ariaLabel) {
      kd_attrTotal++;
      if (kd_calculateStringSimilarity(kd_ariaLabel, kd_expectations.kd_ariaLabel) > 0.8) {
        kd_attrMatches++;
      }
    }
    if (kd_expectations.kd_role) {
      kd_attrTotal++;
      if (kd_role === kd_expectations.kd_role) {
        kd_attrMatches++;
      }
    }

    let kd_classKeywordSim = 0.0;
    if (kd_useKeywords && kd_expectations.kd_keywords && kd_expectations.kd_keywords.length > 0) {
      let kd_classMatches = 0;
      kd_expectations.kd_keywords.forEach(kd_keyword => {
        if (kd_candidateClasses.some(c => c.toLowerCase().includes(kd_keyword))) {
          kd_classMatches++;
        }
      });
      kd_classKeywordSim = kd_classMatches / kd_expectations.kd_keywords.length;
      kd_attrTotal++;
      if (kd_classKeywordSim > 0.5) {
        kd_attrMatches += kd_classKeywordSim;
      }
    }

    if (kd_expectations.kd_attributes && kd_expectations.kd_attributes.length > 0) {
      kd_expectations.kd_attributes.forEach(kd_expectedAttr => {
        const kd_name = kd_expectedAttr.kd_name;
        const kd_expVal = kd_expectedAttr.kd_value;
        if (kd_name && kd_expVal) {
          kd_attrTotal++;
          const kd_candVal = kd_node.getAttribute(kd_name);
          if (kd_candVal !== null) {
            const kd_attrSim = kd_calculateStringSimilarity(kd_candVal, kd_expVal);
            if (kd_attrSim > 0.8) {
              kd_attrMatches += kd_attrSim;
            }
          }
        }
      });
    }

    if (kd_attrTotal > 0) {
      kd_scoreAccumulator += kd_weightAttributes * (kd_attrMatches / kd_attrTotal);
    }

    if (kd_iconExpectations.kd_hasSvg && kd_weightIcon > 0) {
      const kd_svgElement = kd_node.querySelector("svg");
      if (kd_svgElement) {
        kd_scoreAccumulator += kd_weightIcon * kd_scoreSvgStructure(kd_svgElement, kd_iconExpectations);
      }
    }

    if (!kd_skipSpatial && kd_layout.kd_aspectRatio && kd_layout.kd_approximateWidth && kd_weightLayout > 0) {
      const kd_rect = kd_node.getBoundingClientRect();
      if (kd_rect.width > 0 && kd_rect.height > 0) {
        const kd_candRatio = kd_rect.width / kd_rect.height;
        const kd_ratioDiff = Math.abs(kd_candRatio - kd_layout.kd_aspectRatio);
        let kd_layoutScore = 0.0;
        if (kd_ratioDiff < 0.2) kd_layoutScore += 0.5;
        if (Math.abs(kd_rect.width - kd_layout.kd_approximateWidth) < 50) kd_layoutScore += 0.5;
        kd_scoreAccumulator += kd_weightLayout * kd_layoutScore;
      }
    }

    const kd_hasKeywordsConfigured = kd_expectations.kd_keywords && kd_expectations.kd_keywords.length > 0;
    const kd_hasCandidateClasses = kd_candidateClasses.length > 0;

    /**
     * Anchor Proximity and Ancestor Alignment Booster.
     * Evaluates structural and spatial alignment with confidently resolved anchors.
     * If an anchor is a descendant of the candidate node, it confirms the candidate
     * structurally wraps the target, providing a massive wrapping boost.
     * 
     * Strict Safety Check: Locking anchor wrap bonus for large generic containers that
     * show absolutely no matching keywords, text patterns, or semantic labels.
     */
    if (kd_anchors && kd_anchors.size > 0) {
      let kd_wrapBonus = 0.0;
      let kd_proximityBonus = 0.0;

      const kd_ariaSim = kd_expectations.kd_ariaLabel ? kd_calculateStringSimilarity(kd_ariaLabel, kd_expectations.kd_ariaLabel) : 0;
      const kd_textSim = kd_expectations.kd_innerText ? kd_calculateStringSimilarity(kd_node.innerText || kd_node.value || "", kd_expectations.kd_innerText) : 0;
      
      const kd_hasSemanticMatch = kd_classKeywordSim > 0.1 || kd_ariaSim > 0.4 || kd_textSim > 0.4 || (!kd_hasKeywordsConfigured && !kd_expectations.kd_ariaLabel && !kd_expectations.kd_innerText);

      kd_anchors.forEach((kd_anchorNode, kd_anchorId) => {
        if (kd_node.contains(kd_anchorNode) && kd_node !== kd_anchorNode && kd_hasSemanticMatch) {
          kd_wrapBonus = 0.35;
        }

        if (!kd_skipSpatial) {
          try {
            const kd_rect1 = kd_node.getBoundingClientRect();
            const kd_rect2 = kd_anchorNode.getBoundingClientRect();
            const kd_dx = kd_rect1.left - kd_rect2.left;
            const kd_dy = kd_rect1.top - kd_rect2.top;
            const kd_dist = Math.sqrt(kd_dx * kd_dx + kd_dy * kd_dy);
            if (kd_dist < 250) {
              kd_proximityBonus = Math.max(kd_proximityBonus, 0.15);
            } else if (kd_dist < 600) {
              kd_proximityBonus = Math.max(kd_proximityBonus, 0.05);
            }
          } catch (kd_err) {}
        }
      });

      kd_scoreAccumulator += kd_wrapBonus + kd_proximityBonus;
    }

    /**
     * Apply critical false positive penalties.
     * Restricts confidence scores for elements showing key mismatches in text, labels, or classes.
     */
    let kd_penalty = 0.0;
    
    if (kd_expectations.kd_ariaLabel && kd_expectations.kd_ariaLabel.trim().length > 0) {
      const kd_ariaSim = kd_calculateStringSimilarity(kd_ariaLabel, kd_expectations.kd_ariaLabel);
      if (kd_ariaSim < 0.5) {
        kd_penalty += 0.45;
      }
    }

    if (kd_expectations.kd_innerText && kd_expectations.kd_innerText.trim().length > 3) {
      const kd_candidateText = kd_node.innerText || kd_node.value || "";
      const kd_textSim = kd_calculateStringSimilarity(kd_candidateText, kd_expectations.kd_innerText);
      if (kd_textSim < 0.3) {
        kd_penalty += 0.45;
      }
    }

    if (kd_hasKeywordsConfigured && kd_hasCandidateClasses && kd_classKeywordSim === 0) {
      kd_penalty += 0.40;
    }

    // Mismatched and missing attributes are evaluated directly as part of positive attribute weight scoring to ensure symmetry.

    kd_scoreAccumulator -= kd_penalty;

    return {
      kd_confidence: Math.min(1.0, Math.max(0.0, kd_scoreAccumulator)),
      kd_reasons: []
    };
  }

  function kd_generateNewSelector(kd_element) {
    if (!kd_element) return "";
    
    const kd_parts = [];
    let kd_current = kd_element;
    let kd_depth = 0;

    while (kd_current && kd_current !== document.body && kd_depth < 3) {
      if (kd_current.id) {
        kd_parts.unshift(`#${kd_current.id}`);
        break;
      }

      const kd_tagName = kd_current.tagName.toLowerCase();
      const kd_classes = Array.from(kd_current.classList).filter(c => {
        const kd_isDynamic = /ng-tns-|ng-star-inserted|_ngcontent-|css-|[0-9]{5,}/.test(c) || /^ng-(untouched|touched|pristine|dirty|valid|invalid|pending)/.test(c);
        return !kd_isDynamic && c.trim().length > 0;
      });

      if (kd_classes.length > 0) {
        kd_parts.unshift(`${kd_tagName}.${kd_classes.join(".")}`);
      } else {
        kd_parts.unshift(kd_tagName);
      }

      kd_current = kd_current.parentElement;
      kd_depth++;
    }

    return kd_parts.join(" > ");
  }

  function kd_learnElement(kd_elementId, kd_element, kd_oldSelector = "", kd_allDiscoveredNodes = null) {
    if (!kd_element) return null;
    const kd_rect = kd_element.getBoundingClientRect();
    const kd_svg = kd_element.querySelector("svg");

    const kd_newSelector = kd_generateNewSelector(kd_element);
    const kd_selectorsSet = new Set();
    if (kd_oldSelector && kd_oldSelector !== "manual-selection") {
      kd_selectorsSet.add(kd_oldSelector);
    }
    if (kd_newSelector) {
      kd_selectorsSet.add(kd_newSelector);
    }

    /**
     * Parse the parent container context from the hierarchical new selector.
     * Restricts candidate search strictly to this parent subtree at runtime to prevent false positives.
     * Falls back to the old selector's parent path if the new selector is flat.
     */
    let kd_parentContainerSelector = "";
    if (kd_newSelector && kd_newSelector.includes(" > ")) {
      const kd_lastIndex = kd_newSelector.lastIndexOf(" > ");
      kd_parentContainerSelector = kd_newSelector.substring(0, kd_lastIndex).trim();
    } else if (kd_oldSelector && kd_oldSelector !== "manual-selection") {
      const kd_parsed = kd_parseSelector(kd_oldSelector);
      if (kd_parsed && kd_parsed.kd_parentContainerSelector) {
        kd_parentContainerSelector = kd_parsed.kd_parentContainerSelector;
      }
    }

    /**
     * Evaluate and record nearby sibling elements mapped during the session.
     * By comparing physical bounding boxes, we establish a proximity group
     * of related elements to support relative spatial heuristics at runtime.
     */
    const kd_nearbyElements = [];
    if (kd_allDiscoveredNodes) {
      kd_allDiscoveredNodes.forEach((kd_val, kd_otherId) => {
        if (kd_otherId !== kd_elementId && kd_val.kd_node && kd_val.kd_node.isConnected) {
          try {
            const kd_r1 = kd_element.getBoundingClientRect();
            const kd_r2 = kd_val.kd_node.getBoundingClientRect();
            const kd_dx = kd_r1.left - kd_r2.left;
            const kd_dy = kd_r1.top - kd_r2.top;
            const kd_dist = Math.sqrt(kd_dx * kd_dx + kd_dy * kd_dy);
            if (kd_dist < 800) {
              kd_nearbyElements.push(kd_otherId);
            }
          } catch (kd_err) {}
        }
      });
    }

    const kd_attributesList = [];
    const kd_allowedAttrs = ["placeholder", "title", "type", "name", "href", "src"];
    kd_allowedAttrs.forEach(kd_name => {
      const kd_val = kd_element.getAttribute(kd_name);
      if (kd_val) {
        kd_attributesList.push({ kd_name, kd_value: kd_val });
      }
    });

    Array.from(kd_element.attributes).forEach(kd_attr => {
      if (kd_attr.name.startsWith("data-")) {
        kd_attributesList.push({ kd_name: kd_attr.name, kd_value: kd_attr.value });
      }
    });

    return {
      kd_id: kd_elementId,
      kd_selectors: Array.from(kd_selectorsSet),
      kd_newSelector: kd_newSelector,
      kd_expectations: {
        kd_tagName: kd_element.tagName.toUpperCase(),
        kd_role: kd_element.getAttribute("role") || "",
        kd_ariaLabel: kd_element.getAttribute("aria-label") || "",
        kd_innerText: kd_element.innerText || kd_element.value || "",
        kd_attributes: kd_attributesList
      },
      kd_layout: {
        kd_aspectRatio: kd_rect.width > 0 && kd_rect.height > 0 ? Number((kd_rect.width / kd_rect.height).toFixed(2)) : 1.0,
        kd_approximateWidth: Math.round(kd_rect.width)
      },
      kd_iconExpectations: {
        kd_hasSvg: !!kd_svg,
        kd_svgPathCount: kd_svg ? kd_svg.querySelectorAll("path").length : 0,
        kd_svgViewBox: kd_svg ? (kd_svg.getAttribute("viewBox") || "0 0 24 24") : "0 0 24 24"
      },
      kd_relations: {
        kd_parentContainerSelector,
        kd_nearbyElements
      }
    };
  }

  // --- Visual Highlighter Badge ---
  function kd_highlightElement(kd_element, kd_label, kd_confidence) {
    if (!kd_element) return;
    const kd_existingBadges = document.querySelectorAll(`.kd-badge-${kd_label}`);
    kd_existingBadges.forEach(kd_b => kd_b.remove());

    kd_element.style.outline = "3px dashed #28a745";
    kd_element.style.outlineOffset = "3px";
    kd_element.style.boxShadow = "0 0 15px rgba(40, 167, 69, 0.6)";

    const kd_badge = document.createElement("div");
    kd_badge.className = `kd-healer-highlight-badge kd-badge-${kd_label}`;
    kd_badge.innerText = `${kd_label} (${Math.round(kd_confidence * 100)}%)`;
    
    Object.assign(kd_badge.style, {
      position: "absolute",
      backgroundColor: "rgba(40, 167, 69, 0.9)",
      color: "#ffffff",
      padding: "4px 8px",
      borderRadius: "4px",
      fontSize: "11px",
      fontFamily: "monospace",
      fontWeight: "bold",
      zIndex: "999999",
      pointerEvents: "auto",
      cursor: "pointer",
      boxShadow: "0 2px 5px rgba(0,0,0,0.2)"
    });

    /**
     * Bind click event handler to programmatically select and focus drawer cards.
     * Integrates bidirectional binding transitions seamlessly.
     */
    kd_badge.addEventListener("click", (kd_ev) => {
      kd_ev.preventDefault();
      kd_ev.stopPropagation();
      if (typeof kd_focusDrawerCard === "function") {
        kd_focusDrawerCard(kd_label);
      }
      if (typeof kd_flashPageHighlight === "function") {
        kd_flashPageHighlight(kd_label);
      }
    });

    document.body.appendChild(kd_badge);
    
    const kd_updatePosition = () => {
      if (!kd_element.isConnected) {
        kd_badge.remove();
        return;
      }
      const kd_rect = kd_element.getBoundingClientRect();
      
      /**
       * Compute safe viewport-aligned coordinates.
       * Prevents badges from rendering above the top viewport boundary when elements sit at page limits.
       */
      let kd_top = window.scrollY + kd_rect.top - 22;
      if (kd_rect.top < 25) {
        kd_top = window.scrollY + kd_rect.top + 5;
      }
      const kd_left = window.scrollX + kd_rect.left;

      /**
       * Resolve badge collisions dynamically.
       * Iterates existing badges to calculate overlaps and applies a vertical offset to stack overlapping badges vertically.
       */
      let kd_collisionOffset = 0;
      let kd_hasCollision = true;
      let kd_attempts = 0;

      while (kd_hasCollision && kd_attempts < 10) {
        kd_hasCollision = false;
        const kd_otherBadges = document.querySelectorAll(".kd-healer-highlight-badge");
        for (const kd_other of kd_otherBadges) {
          if (kd_other === kd_badge) {
            continue;
          }
          
          const kd_otherTop = parseFloat(kd_other.style.top);
          const kd_otherLeft = parseFloat(kd_other.style.left);
          
          if (!isNaN(kd_otherTop) && !isNaN(kd_otherLeft)) {
            const kd_distX = Math.abs(kd_left - kd_otherLeft);
            const kd_distY = Math.abs((kd_top + kd_collisionOffset) - kd_otherTop);
            
            if (kd_distX < 120 && kd_distY < 20) {
              kd_collisionOffset += 22;
              kd_hasCollision = true;
              break;
            }
          }
        }
        kd_attempts++;
      }

      kd_badge.style.top = `${kd_top + kd_collisionOffset}px`;
      kd_badge.style.left = `${kd_left}px`;
    };

    kd_updatePosition();
    window.addEventListener("scroll", kd_updatePosition);
    window.addEventListener("resize", kd_updatePosition);
  }

  // --- Dynamic Sandbox Widget State & UI ---
  let kd_sandboxInputSelectors = {};
  const kd_sandboxVerifiedFingerprints = new Map();
  const kd_liveCatchIntervals = new Map();
  const kd_aiValidationResults = new Map();

  /**
   * Version 1.5 Keyboard Snapping and Active Live Capture State structures.
   */
  let kd_activeLiveCatchId = null;
  let kd_lastCapturedCandidate = null;
  let kd_lastCapturedScore = 0;
  let kd_globalKeydownHandlerAttached = false;
  let kd_globalLastResultsList = [];

  /**
   * State structures tracking manual click selection processes.
   */
  let kd_activeManualPickId = null;
  let kd_activeManualPickHandler = null;

  let kd_panelSide = "right";

  function kd_togglePanelSide() {
    const kd_trigger = document.getElementById("kd-floating-trigger");
    const kd_drawer = document.getElementById("kd-main-drawer");
    if (!kd_trigger || !kd_drawer) return;

    if (kd_panelSide === "right") {
      kd_panelSide = "left";
      kd_trigger.style.right = "auto";
      kd_trigger.style.left = "20px";
      kd_drawer.style.right = "auto";
      kd_drawer.style.left = kd_drawer.classList.contains("kd-open") ? "0" : "-420px";
      kd_drawer.style.borderLeft = "none";
      kd_drawer.style.borderRight = "1px solid rgba(255,255,255,0.08)";
      kd_drawer.style.boxShadow = "10px 0 40px rgba(0,0,0,0.5)";
    } else {
      kd_panelSide = "right";
      kd_trigger.style.left = "auto";
      kd_trigger.style.right = "20px";
      kd_drawer.style.left = "auto";
      kd_drawer.style.right = kd_drawer.classList.contains("kd-open") ? "0" : "-420px";
      kd_drawer.style.borderRight = "none";
      kd_drawer.style.borderLeft = "1px solid rgba(255,255,255,0.08)";
      kd_drawer.style.boxShadow = "-10px 0 40px rgba(0,0,0,0.5)";
    }

    kd_updateSideToggleTab();
  }

  function kd_updateSideToggleTab() {
    const kd_tab = document.getElementById("kd-side-toggle-tab");
    if (!kd_tab) return;
    
    kd_tab.innerHTML = "";
    const kd_svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    kd_svg.setAttribute("width", "18");
    kd_svg.setAttribute("height", "18");
    kd_svg.setAttribute("viewBox", "0 0 24 24");
    kd_svg.setAttribute("fill", "none");
    kd_svg.setAttribute("stroke", "currentColor");
    kd_svg.setAttribute("stroke-width", "2.5");
    kd_svg.setAttribute("stroke-linecap", "round");
    kd_svg.setAttribute("stroke-linejoin", "round");

    const kd_polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    
    if (kd_panelSide === "right") {
      kd_polyline.setAttribute("points", "15 18 9 12 15 6");
      kd_tab.style.left = "-36px";
      kd_tab.style.right = "auto";
      kd_tab.style.borderRadius = "8px 0 0 8px";
      kd_tab.style.borderRight = "none";
      kd_tab.style.borderLeft = "1px solid rgba(255, 255, 255, 0.08)";
      kd_tab.title = "Move Panel Left";
    } else {
      kd_polyline.setAttribute("points", "9 18 15 12 9 6");
      kd_tab.style.right = "-36px";
      kd_tab.style.left = "auto";
      kd_tab.style.borderRadius = "0 8px 8px 0";
      kd_tab.style.borderLeft = "none";
      kd_tab.style.borderRight = "1px solid rgba(255, 255, 255, 0.08)";
      kd_tab.title = "Move Panel Right";
    }
    
    kd_svg.appendChild(kd_polyline);
    kd_tab.appendChild(kd_svg);
  }

  let kd_activeResultsTab = "high";

  /**
   * Evaluates whether two tag names represent a semantic or component-level match.
   * Handles custom library abbreviations such as Angular Material aliases.
   */
  function kd_isTagMatch(kd_currentTag, kd_expectedTag) {
    const kd_cur = (kd_currentTag || "").toUpperCase();
    const kd_exp = (kd_expectedTag || "").toUpperCase();
    
    if (kd_cur === kd_exp) {
      return true;
    }
    
    const kd_hasCurHyphen = kd_cur.includes("-");
    const kd_hasExpHyphen = kd_exp.includes("-");
    
    if (kd_hasCurHyphen || kd_hasExpHyphen) {
      const kd_curParts = kd_hasCurHyphen ? kd_cur.split("-") : [kd_cur];
      const kd_expParts = kd_hasExpHyphen ? kd_exp.split("-") : [kd_exp];
      
      /**
       * We discard the library prefix (the first segment of a hyphenated tag) to prevent
       * false positive matches on different elements. For non-hyphenated tags, we keep
       * the whole name as it represents the raw HTML component itself.
       */
      const kd_curCompKeywords = kd_hasCurHyphen ? kd_curParts.slice(1) : kd_curParts;
      const kd_expCompKeywords = kd_hasExpHyphen ? kd_expParts.slice(1) : kd_expParts;
      const kd_sharedCompKeywords = kd_curCompKeywords.filter(kd_p => kd_expCompKeywords.includes(kd_p));
      
      if (kd_sharedCompKeywords.length >= 1 || 
          (kd_cur.includes("SPINNER") && kd_exp.includes("SPINNER"))) {
        return true;
      }
    }
    
    return false;
  }

  /**
   * Resolves the optimal target element by climbing the DOM hierarchy from the clicked node.
   * Automatically handles SVG vector overlays by ascending directly to parent custom components.
   */
  function kd_resolveTargetElement(kd_clickedElement, kd_expectedTagName) {
    if (!kd_clickedElement || !kd_expectedTagName) {
      return kd_clickedElement;
    }
    
    const kd_targetTag = kd_expectedTagName.toUpperCase();
    let kd_current = kd_clickedElement;
    
    if (["PATH", "CIRCLE", "RECT", "G", "SVG"].includes(kd_current.tagName.toUpperCase())) {
      while (kd_current && ["PATH", "CIRCLE", "RECT", "G", "SVG"].includes(kd_current.tagName.toUpperCase())) {
        kd_current = kd_current.parentElement;
      }
      if (kd_current && kd_current.tagName.includes("-")) {
        return kd_current;
      }
    }
    
    let kd_temp = kd_current;
    for (let kd_depth = 0; kd_depth < 6; kd_depth++) {
      if (!kd_temp || kd_temp === document.body) {
        break;
      }
      if (kd_isTagMatch(kd_temp.tagName, kd_targetTag)) {
        return kd_temp;
      }
      if (kd_targetTag === "BUTTON" && (kd_temp.tagName.toUpperCase() === "A" || kd_temp.tagName.toUpperCase() === "DIV") && kd_temp.getAttribute("role") === "button") {
        return kd_temp;
      }
      kd_temp = kd_temp.parentElement;
    }
    
    return kd_current || kd_clickedElement;
  }

  function kd_injectTypography() {
    if (document.getElementById("kd-font-link")) return;
    const kd_link = document.createElement("link");
    kd_link.id = "kd-font-link";
    kd_link.rel = "stylesheet";
    kd_link.href = "https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;700&display=swap";
    document.head.appendChild(kd_link);
  }

  function kd_injectStyles() {
    if (document.getElementById("kd-sandbox-styles")) return;
    const kd_style = document.createElement("style");
    kd_style.id = "kd-sandbox-styles";
    kd_style.textContent = `
      .kd-root { font-family: 'Outfit', sans-serif; color: #e2e8f0; box-sizing: border-box; user-select: none; -webkit-user-select: none; }
      .kd-root * { box-sizing: border-box; transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1); }
      .kd-root *:focus { outline: none !important; }
      .kd-root textarea, .kd-root input { user-select: text !important; -webkit-user-select: text !important; }
      .kd-picking-mode *:not(.kd-root):not(.kd-root *) { cursor: crosshair !important; }
      #kd-floating-trigger {
        position: fixed; top: 20px; right: 20px; width: 56px; height: 56px; border-radius: 50%;
        background: linear-gradient(135deg, #7c3aed, #4f46e5);
        box-shadow: 0 10px 25px rgba(124, 58, 237, 0.4), inset 0 1px 1px rgba(255,255,255,0.2);
        border: 1px solid rgba(255,255,255,0.1); display: flex; align-items: center; justify-content: center;
        cursor: pointer; z-index: 999999;
      }
      #kd-floating-trigger:hover { transform: translateY(-2px) scale(1.05); box-shadow: 0 15px 30px rgba(124, 58, 237, 0.6); }
      #kd-floating-trigger svg { width: 24px; height: 24px; fill: #ffffff; }
      #kd-main-drawer {
        position: fixed; top: 0; right: -420px; width: 400px; height: 100vh;
        background: rgba(15, 15, 22, 0.85); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
        box-shadow: -10px 0 40px rgba(0,0,0,0.5); border-left: 1px solid rgba(255,255,255,0.08);
        z-index: 999998; display: flex; flex-direction: column; padding: 30px 24px;
      }
      #kd-main-drawer.kd-open { right: 0; }
      .kd-drawer-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 24px; border-bottom: 1px solid rgba(255,255,255,0.06); padding-bottom: 15px; }
      .kd-drawer-title { font-size: 20px; font-weight: 700; background: linear-gradient(to right, #a78bfa, #818cf8); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
      .kd-close-btn { cursor: pointer; opacity: 0.6; }
      .kd-close-btn:hover { opacity: 1; }
      .kd-form-section { flex: 1; overflow-y: auto; margin-bottom: 20px; padding-right: 5px; }
      .kd-form-section::-webkit-scrollbar { width: 6px; }
      .kd-form-section::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 3px; }
      .kd-label { font-size: 13px; font-weight: 600; color: #94a3b8; margin-bottom: 8px; display: block; }
      .kd-textarea { width: 100%; height: 150px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 12px; color: #f1f5f9; font-family: monospace; font-size: 12px; resize: none; outline: none; margin-bottom: 15px; }
      .kd-textarea:focus { border-color: #818cf8; background: rgba(255,255,255,0.06); }
      .kd-file-upload-btn { display: block; width: 100%; text-align: center; background: rgba(255,255,255,0.03); border: 1px dashed rgba(255,255,255,0.15); border-radius: 8px; padding: 15px; cursor: pointer; margin-bottom: 20px; }
      .kd-file-upload-btn:hover { background: rgba(255,255,255,0.06); border-color: #818cf8; }
      .kd-btn-primary { width: 100%; background: linear-gradient(135deg, #7c3aed, #4f46e5); color: #ffffff; border: none; padding: 14px; border-radius: 8px; font-size: 15px; font-weight: 600; cursor: pointer; box-shadow: 0 4px 15px rgba(124, 58, 237, 0.3); }
      .kd-btn-primary:hover { transform: translateY(-2px); box-shadow: 0 8px 20px rgba(124, 58, 237, 0.5); }
      #kd-loader-overlay { position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(10, 10, 15, 0.7); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); z-index: 9999999; display: flex; flex-direction: column; align-items: center; justify-content: center; }
      .kd-spinner-ring { width: 120px; height: 120px; border-radius: 50%; border: 4px solid rgba(255,255,255,0.05); border-top-color: #7c3aed; border-bottom-color: #4f46e5; animation: kd_spin 1.5s linear infinite; position: relative; }
      .kd-loader-percentage { position: absolute; font-size: 24px; font-weight: 700; color: #ffffff; text-shadow: 0 0 10px rgba(124,58,237,0.5); }
      .kd-loader-text { margin-top: 24px; font-size: 16px; font-weight: 600; color: #a78bfa; letter-spacing: 1px; }
      @keyframes kd_spin { to { transform: rotate(360deg); } }
      .kd-result-card { background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.06); border-radius: 8px; padding: 15px; margin-bottom: 12px; }
      .kd-result-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
      .kd-result-id { font-weight: 700; font-size: 14px; color: #ffffff; }
      .kd-result-score { font-size: 12px; font-weight: 700; padding: 2px 6px; border-radius: 4px; }
      .kd-score-high { background: rgba(16, 185, 129, 0.15); color: #10b981; }
      .kd-score-low { background: rgba(239, 68, 68, 0.15); color: #ef4444; }
      .kd-result-details { font-size: 11px; color: #94a3b8; font-family: monospace; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 10px; }
      .kd-action-row { display: flex; gap: 8px; }
      .kd-btn-action { flex: 1; padding: 8px; border-radius: 6px; font-size: 11px; font-weight: 600; cursor: pointer; text-align: center; border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.04); color: #ffffff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .kd-btn-action:hover { background: rgba(255,255,255,0.08); }
      .kd-btn-save-active { background: rgba(16, 185, 129, 0.2); border-color: #10b981; color: #10b981; }
      .kd-btn-save-active:hover { background: rgba(16, 185, 129, 0.3); }
      .kd-cart-badge { font-size: 10px; background: #ef4444; color: #ffffff; border-radius: 50%; width: 18px; height: 18px; display: flex; align-items: center; justify-content: center; position: absolute; top: -2px; right: -2px; font-weight: 700; }
      
      @keyframes kd-pulse {
        0% { box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.7); }
        70% { box-shadow: 0 0 0 8px rgba(59, 130, 246, 0); }
        100% { box-shadow: 0 0 0 0 rgba(59, 130, 246, 0); }
      }
      .kd-btn-pulse-active {
        background: linear-gradient(135deg, #3b82f6, #1d4ed8) !important;
        border-color: #3b82f6 !important;
        color: #ffffff !important;
        animation: kd-pulse 1.5s infinite !important;
      }
      
      @keyframes kd-pulse-amber {
        0% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.7); }
        70% { box-shadow: 0 0 0 10px rgba(245, 158, 11, 0); }
        100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); }
      }
      .kd-btn-pulse-amber {
        background: linear-gradient(135deg, #f59e0b, #d97706) !important;
        border-color: #f59e0b !important;
        color: #ffffff !important;
        animation: kd-pulse-amber 1.5s infinite !important;
      }
      
      /* Sleek Results Tabs */
      .kd-tabs-container {
        display: flex;
        gap: 8px;
        margin-bottom: 16px;
        border-bottom: 1px solid rgba(255,255,255,0.06);
        padding-bottom: 8px;
      }
      .kd-tab-header {
        flex: 1;
        padding: 10px 6px;
        text-align: center;
        font-size: 12px;
        font-weight: 700;
        color: #94a3b8;
        cursor: pointer;
        border-radius: 6px;
        background: rgba(255,255,255,0.02);
        border: 1px solid rgba(255,255,255,0.04);
        transition: all 0.2s ease;
      }
      .kd-tab-header:hover {
        background: rgba(255,255,255,0.06);
        color: #ffffff;
      }
      .kd-tab-header.kd-active {
        color: #ffffff;
        background: rgba(124, 58, 237, 0.15);
        border-color: rgba(124, 58, 237, 0.4);
        box-shadow: 0 0 10px rgba(124, 58, 237, 0.1);
      }
      
      .kd-ai-dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        border-radius: 50%;
        transition: all 0.3s ease;
      }
      .kd-ai-dot.kd-ai-verified {
        background-color: #10b981;
        box-shadow: 0 0 8px #10b981;
      }
      .kd-ai-dot.kd-ai-warning {
        background-color: #ef4444;
        box-shadow: 0 0 8px #ef4444;
        cursor: help;
      }
      .kd-btn-save-heuristic {
        background: rgba(16, 185, 129, 0.12) !important;
        border-color: rgba(16, 185, 129, 0.3) !important;
        color: #2ecc71 !important;
      }
      .kd-btn-save-heuristic:hover {
        background: rgba(16, 185, 129, 0.2) !important;
      }
      .kd-btn-save-ai-verified {
        background: #10b981 !important;
        border-color: #10b981 !important;
        color: #ffffff !important;
        box-shadow: 0 0 10px rgba(16, 185, 129, 0.3) !important;
      }
      .kd-btn-save-ai-verified:hover {
        background: #059669 !important;
      }
      .kd-result-card.kd-card-focused {
        border-color: #818cf8 !important;
        box-shadow: 0 0 15px rgba(129, 140, 248, 0.4) !important;
        background: rgba(129, 140, 248, 0.08) !important;
      }
      @keyframes kd-card-glow {
        0% { border-color: #a78bfa; box-shadow: 0 0 20px rgba(167, 139, 250, 0.6); }
        100% { border-color: #818cf8; box-shadow: 0 0 15px rgba(129, 140, 248, 0.4); }
      }
      
      .kd-side-toggle-tab {
        position: absolute;
        top: 30px;
        width: 36px;
        height: 36px;
        background: rgba(15, 15, 22, 0.6);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        border: 1px solid rgba(255, 255, 255, 0.08);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: #94a3b8;
        z-index: 999999;
        opacity: 0.7;
        transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      }
      .kd-side-toggle-tab:hover {
        opacity: 1;
        color: #ffffff;
        background: rgba(124, 58, 237, 0.2);
        border-color: rgba(124, 58, 237, 0.4);
        box-shadow: 0 0 10px rgba(124, 58, 237, 0.2);
      }
    `;
    document.head.appendChild(kd_style);
  }

  function kd_parseInputText(kd_text) {
    const kd_cleanText = kd_text.replace(/\/\*[\s\S]*?\*\/|([^\\:]|^)\/\/.*$/gm, "");
    const kd_regex = /(\w+)\s*:\s*['"`]([^'"`]+)['"`]/g;
    let kd_match;
    const kd_selectors = {};
    while ((kd_match = kd_regex.exec(kd_cleanText)) !== null) {
      kd_selectors[kd_match[1]] = kd_match[2];
    }
    return kd_selectors;
  }

  async function kd_triggerScanProgressOverlay() {
    const kd_overlay = document.createElement("div");
    kd_overlay.id = "kd-loader-overlay";
    const kd_container = document.createElement("div");
    kd_container.style.cssText = "display:flex; align-items:center; justify-content:center; position:relative;";
    const kd_spinner = document.createElement("div");
    kd_spinner.className = "kd-spinner-ring";
    const kd_percent = document.createElement("div");
    kd_percent.className = "kd-loader-percentage";
    kd_percent.id = "kd-progress-percent";
    kd_percent.textContent = "0%";

    kd_container.appendChild(kd_spinner);
    kd_container.appendChild(kd_percent);

    const kd_label = document.createElement("div");
    kd_label.className = "kd-loader-text";
    kd_label.id = "kd-progress-label";
    kd_label.textContent = "ANALYZING DOM...";

    kd_overlay.appendChild(kd_container);
    kd_overlay.appendChild(kd_label);
    document.body.appendChild(kd_overlay);

    const kd_percentEl = document.getElementById("kd-progress-percent");
    const kd_labelEl = document.getElementById("kd-progress-label");
    const kd_labels = ["TRAVERSING DOM SHADOW ROOTS", "COMPUTING HEURISTIC SCORES", "MAPPING RELATIONSHIP GRAPHS", "RESOLVING CANDIDATES"];
    
    for (let kd_p = 0; kd_p <= 100; kd_p += 4) {
      if (kd_percentEl) kd_percentEl.textContent = `${kd_p}%`;
      if (kd_p % 24 === 0 && kd_labelEl) {
        kd_labelEl.textContent = kd_labels[Math.floor(kd_p / 26) % kd_labels.length];
      }
      await new Promise(kd_resolve => setTimeout(kd_resolve, 30));
    }
    document.body.removeChild(kd_overlay);
  }

  function kd_updateCartBadge() {
    const kd_badge = document.getElementById("kd-save-badge");
    if (!kd_badge) return;
    const kd_count = Object.keys(kd_sandboxInputSelectors).length;
    kd_badge.textContent = kd_count;
    kd_badge.style.display = kd_count > 0 ? "flex" : "none";
  }

  function kd_createFloatingTrigger() {
    if (document.getElementById("kd-floating-trigger")) return;
    const kd_trigger = document.createElement("div");
    kd_trigger.id = "kd-floating-trigger";
    kd_trigger.className = "kd-root";
    
    const kd_svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    kd_svg.setAttribute("viewBox", "0 0 24 24");
    const kd_path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_path.setAttribute("d", "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z");
    kd_svg.appendChild(kd_path);
    
    const kd_badge = document.createElement("div");
    kd_badge.className = "kd-cart-badge";
    kd_badge.id = "kd-save-badge";
    kd_badge.style.display = "none";
    kd_badge.textContent = "0";
    
    kd_trigger.appendChild(kd_svg);
    kd_trigger.appendChild(kd_badge);
    document.body.appendChild(kd_trigger);

    if (kd_panelSide === "left") {
      kd_trigger.style.right = "auto";
      kd_trigger.style.left = "20px";
    } else {
      kd_trigger.style.left = "auto";
      kd_trigger.style.right = "20px";
    }

    let kd_clickTimeout = null;
    kd_trigger.addEventListener("click", () => {
      if (kd_clickTimeout) {
        clearTimeout(kd_clickTimeout);
        kd_clickTimeout = null;
        return;
      }

      kd_clickTimeout = setTimeout(() => {
        const kd_drawer = document.getElementById("kd-main-drawer");
        if (kd_drawer) {
          kd_drawer.classList.toggle("kd-open");
          if (kd_panelSide === "left") {
            kd_drawer.style.left = kd_drawer.classList.contains("kd-open") ? "0" : "-420px";
            kd_drawer.style.right = "auto";
          } else {
            kd_drawer.style.right = kd_drawer.classList.contains("kd-open") ? "0" : "-420px";
            kd_drawer.style.left = "auto";
          }
          
          if (kd_drawer.classList.contains("kd-open")) {
            kd_trigger.style.display = "none";
          }
        }
        kd_clickTimeout = null;
      }, 250);
    });

    kd_trigger.addEventListener("dblclick", (kd_ev) => {
      kd_ev.preventDefault();
      kd_ev.stopPropagation();
      kd_togglePanelSide();
    });
  }

  async function kd_handleStartScanAction() {
    const kd_textarea = document.getElementById("kd-selectors-textarea");
    let kd_selectors;
    if (kd_textarea) {
      kd_selectors = kd_parseInputText(kd_textarea.value);
      kd_sandboxInputSelectors = kd_selectors;
    } else {
      kd_selectors = kd_sandboxInputSelectors;
    }

    if (!kd_selectors || Object.keys(kd_selectors).length === 0) {
      alert("Please paste selector key-values or upload a file first.");
      return;
    }

    /**
     * Reset and disconnect any active manual picking handlers, global picking click listeners,
     * and live catch mutation observers to prevent dangling event listeners and memory leaks.
     */
    if (kd_activeManualPickHandler) {
      document.removeEventListener("click", kd_activeManualPickHandler, true);
      kd_activeManualPickHandler = null;
      kd_activeManualPickId = null;
    }
    document.removeEventListener("click", kd_handleGlobalPickingClick, true);
    document.body.classList.remove("kd-picking-mode");

    kd_liveCatchIntervals.forEach(kd_observer => {
      if (kd_observer) {
        kd_observer.disconnect();
      }
    });
    kd_liveCatchIntervals.clear();
    kd_activeLiveCatchId = null;
    kd_lastCapturedCandidate = null;
    kd_lastCapturedScore = 0;

    kd_sandboxVerifiedFingerprints.clear();
    kd_updateCartBadge();

    document.querySelectorAll(".kd-healer-highlight-badge").forEach(kd_el => kd_el.remove());

    await kd_triggerScanProgressOverlay();

    const kd_resultsList = [];
    const kd_anchors = new Map();

    /**
     * Pass 1: Resolve perfect exact matches to establish anchor nodes.
     */
    Object.keys(kd_selectors).forEach(kd_id => {
      const kd_oldSelector = kd_selectors[kd_id];
      try {
        const kd_exactNode = kd_querySelectorShadow(document, kd_oldSelector);
        if (kd_exactNode && kd_isElementVisible(kd_exactNode)) {
          kd_anchors.set(kd_id, kd_exactNode);
          console.log(`%c[R-DIL] Anchor resolved for "${kd_id}":`, "color: #10b981; font-weight: bold;", kd_exactNode);
        }
      } catch (kd_err) {}
    });

    /**
     * Pass 2: Run heuristic and anchor-guided structural scoring.
     */
    Object.keys(kd_selectors).forEach(kd_id => {
      const kd_oldSelector = kd_selectors[kd_id];
      const kd_parsed = kd_parseSelector(kd_oldSelector);
      
      const kd_config = { 
        kd_expectations: { 
          kd_tagName: kd_parsed.kd_tagName, 
          kd_keywords: kd_parsed.kd_keywords,
          kd_attributes: kd_parsed.kd_attributes,
          kd_isEditor: kd_id.toLowerCase().includes("editor")
        },
        kd_relations: {
          kd_parentContainerSelector: kd_parsed && kd_parsed.kd_parentContainerSelector ? kd_parsed.kd_parentContainerSelector : ""
        }
      };

      let kd_best = null;
      let kd_highestScore = 0.0;

      if (kd_anchors.has(kd_id)) {
        kd_best = kd_anchors.get(kd_id);
        kd_highestScore = 1.0;
      } else {
        let kd_candidates = kd_findCandidates(document, kd_config);
        kd_candidates.forEach(kd_c => {
          const { kd_confidence } = kd_scoreNode(kd_c, kd_config, kd_anchors);
          if (kd_confidence > kd_highestScore) {
            kd_highestScore = kd_confidence;
            kd_best = kd_c;
          }
        });

        if (!kd_best || kd_highestScore < 0.25) {
          const kd_deepCandidates = kd_findCandidates(document, { ...kd_config, kd_includeHidden: true });
          kd_deepCandidates.forEach(kd_c => {
            const { kd_confidence } = kd_scoreNode(kd_c, kd_config, kd_anchors);
            if (kd_confidence > kd_highestScore) {
              kd_highestScore = kd_confidence;
              kd_best = kd_c;
            }
          });
        }
      }

      kd_resultsList.push({
        kd_id,
        kd_oldSelector,
        kd_node: kd_best,
        kd_confidence: kd_highestScore
      });

      if (kd_best && kd_highestScore > 0.25) {
        kd_highlightElement(kd_best, kd_id, kd_highestScore);
        
        /**
         * Auto-save resolved elements by default only for high confidence scores.
         * Low confidence matches are highlighted but require manual user validation to save.
         */
        if (kd_highestScore >= 0.75) {
          kd_sandboxVerifiedFingerprints.set(kd_id, {
            kd_node: kd_best,
            kd_oldSelector: kd_oldSelector
          });
        }
      }
    });

    kd_updateCartBadge();
    
    kd_globalLastResultsList = kd_resultsList;

    kd_renderResults(kd_resultsList);
  }

  /**
   * Generates a versioned locator configuration package and triggers a download.
   * Compiles discovered element fingerprints and serializes them into a premium JSON payload.
   */
  function kd_exportConfig() {
    if (kd_sandboxVerifiedFingerprints.size === 0) {
      alert("No verified mappings to export. Please process selectors and verify them.");
      return;
    }
    const kd_fingerprintsList = [];
    kd_sandboxVerifiedFingerprints.forEach((kd_val, kd_id) => {
      const kd_cfg = kd_learnElement(kd_id, kd_val.kd_node, kd_val.kd_oldSelector, kd_sandboxVerifiedFingerprints);
      if (kd_cfg) {
        kd_fingerprintsList.push(kd_cfg);
      }
    });

    const kd_configPackage = {
      kd_schemaVersion: 1,
      kd_generatedAt: new Date().toISOString(),
      kd_siteFingerprint: {
        kd_host: window.location.host,
        kd_pathname: window.location.pathname
      },
      kd_fingerprints: kd_fingerprintsList
    };

    const kd_jsonString = JSON.stringify(kd_configPackage, null, 2);
    
    const kd_blob = new Blob([kd_jsonString], { type: "application/json" });
    const kd_url = URL.createObjectURL(kd_blob);
    const kd_a = document.createElement("a");
    kd_a.href = kd_url;
    kd_a.download = `kd_selector_heal_config_${Date.now()}.json`;
    document.body.appendChild(kd_a);
    kd_a.click();
    document.body.removeChild(kd_a);
    URL.revokeObjectURL(kd_url);

    console.log("%c[kd-selector-heal] Package generated and downloaded successfully!", "color: #28a745; font-weight: bold;");
  }

  /**
   * Finalizes the dynamic element capture sequence.
   * Toggles observers off, registers discovered fingerprints, triggers high-fidelity
   * visualizations, updates badge indicators, and refreshes local draw views.
   */
  function kd_finalizeElementCapture(kd_res, kd_node, kd_confidence, kd_observer, kd_resultsList) {
    if (kd_observer) {
      kd_observer.disconnect();
    }
    kd_liveCatchIntervals.delete(kd_res.kd_id);
    
    if (kd_activeLiveCatchId === kd_res.kd_id) {
      kd_activeLiveCatchId = null;
      kd_lastCapturedCandidate = null;
      kd_lastCapturedScore = 0;
    }

    kd_sandboxVerifiedFingerprints.set(kd_res.kd_id, {
      kd_node: kd_node,
      kd_oldSelector: kd_res.kd_oldSelector
    });

    kd_highlightElement(kd_node, kd_res.kd_id, kd_confidence);
    kd_updateCartBadge();

    console.log(
      `%c[kd-selector-heal Live Catch] ✔ Successfully captured dynamic element for "${kd_res.kd_id}"! (Confidence: ${(kd_confidence * 100).toFixed(0)}%)`,
      "color: #10b981; font-weight: bold;"
    );

    kd_res.kd_node = kd_node;
    kd_res.kd_confidence = kd_confidence;
    kd_renderResults(kd_resultsList);
  }

  /**
   * Intercepts physical user clicks inside the capturing phase when keyboard modifier states are active.
   * Guarantees we retrieve target structures before dynamic page code handles event execution to delete them.
   */
  function kd_handleGlobalPickingClick(kd_event) {
    if (!kd_activeLiveCatchId) {
      return;
    }

    /**
     * Bypass global catching clicks inside our own visual dialog elements.
     * This allows interacting with drawer controls without deactivating picking mode.
     */
    if (kd_event.target.closest("#kd-main-drawer") || kd_event.target.closest("#kd-floating-trigger")) {
      return;
    }

    kd_event.preventDefault();
    kd_event.stopPropagation();

    document.body.classList.remove("kd-picking-mode");
    document.removeEventListener("click", kd_handleGlobalPickingClick, true);

    const kd_res = kd_globalFindResultById(kd_activeLiveCatchId);
    const kd_observer = kd_liveCatchIntervals.get(kd_activeLiveCatchId);

    let kd_targetElement = kd_event.target;
    if (kd_res) {
      const kd_parsed = kd_parseSelector(kd_res.kd_oldSelector);
      if (kd_parsed && kd_parsed.kd_tagName) {
        kd_targetElement = kd_resolveTargetElement(kd_targetElement, kd_parsed.kd_tagName);
      }
      kd_finalizeElementCapture(kd_res, kd_targetElement, 1.0, kd_observer, kd_globalLastResultsList);
    }
  }

  /**
   * Searches the active scan results cache by its unique identifier.
   * Connects action listener closures directly to targeted selector schemas.
   */
  function kd_globalFindResultById(kd_id) {
    if (!kd_globalLastResultsList) {
      return null;
    }
    return kd_globalLastResultsList.find(r => r.kd_id === kd_id);
  }

  /**
   * Monitors global physical keyboard keystrokes to detect manual capture activation combos.
   * Seamlessly manages cursor overrides and recovers dynamic elements hidden in removed subtrees.
   */
  function kd_handleGlobalKeyboardShortcuts(kd_event) {
    if (!kd_activeLiveCatchId) {
      return;
    }

    const kd_ctrlAndShiftHeld = kd_event.ctrlKey && kd_event.shiftKey;

    if (kd_ctrlAndShiftHeld && kd_event.key.toLowerCase() === "z") {
      kd_event.preventDefault();
      if (kd_lastCapturedCandidate) {
        console.log(`%c[kd-selector-heal] Snap Last triggered! Restoring disappearing candidate node...`, "color: #10b981; font-weight: bold;");
        const kd_res = kd_globalFindResultById(kd_activeLiveCatchId);
        const kd_observer = kd_liveCatchIntervals.get(kd_activeLiveCatchId);
        if (kd_res) {
          kd_finalizeElementCapture(kd_res, kd_lastCapturedCandidate, kd_lastCapturedScore, kd_observer, kd_globalLastResultsList);
        }
      } else {
        console.warn("[kd-selector-heal] No disappearing candidates found in removed subtrees to snap!");
      }
      return;
    }

    if (kd_ctrlAndShiftHeld) {
      document.body.classList.add("kd-picking-mode");
      document.addEventListener("click", kd_handleGlobalPickingClick, true);
    }
  }

  /**
   * Toggles cursor styling back to normal states once keyboard modifiers are released by the user.
   * Prevents crosshairs from locking window controls when picking shortcuts are cancelled.
   */
  function kd_handleGlobalKeyboardRelease(kd_event) {
    if (!kd_event.ctrlKey || !kd_event.shiftKey) {
      document.body.classList.remove("kd-picking-mode");
    }
  }

  /**
   * Global blur callback handler that deactivates picking cursor overrides.
   * This guarantees the picking class is removed even if a keyup event is missed.
   */
  function kd_handleGlobalWindowBlur() {
    document.body.classList.remove("kd-picking-mode");
  }

  /**
   * Establishes persistent global keyboard interceptors to catch shortcuts dynamically.
   * Runs once during lifecycle bootstrap to avoid multiple redundant listener allocations.
   */
  function kd_attachGlobalKeyboardInterceptors() {
    if (kd_globalKeydownHandlerAttached) {
      return;
    }
    document.addEventListener("keydown", kd_handleGlobalKeyboardShortcuts);
    document.addEventListener("keyup", kd_handleGlobalKeyboardRelease);
    window.addEventListener("blur", kd_handleGlobalWindowBlur);
    kd_globalKeydownHandlerAttached = true;
  }

  /**
   * Synchronizes active page highlights by filtering elements matching the current tab.
   * Removes obsolete highlights and badges before drawing targets corresponding to high or low confidence.
   */
  function kd_syncHighlights() {
    if (kd_globalLastResultsList) {
      kd_globalLastResultsList.forEach(kd_res => {
        if (kd_res.kd_node) {
          kd_res.kd_node.style.outline = "";
          kd_res.kd_node.style.outlineOffset = "";
          kd_res.kd_node.style.boxShadow = "";
        }
      });
    }

    document.querySelectorAll(".kd-healer-highlight-badge").forEach(kd_badge => kd_badge.remove());

    const kd_highConfidence = kd_globalLastResultsList.filter(r => r.kd_node && r.kd_confidence >= 0.75);
    const kd_lowOrMissing = kd_globalLastResultsList.filter(r => r.kd_node && r.kd_confidence < 0.75);

    const kd_elementsToHighlight = kd_activeResultsTab === "high" ? kd_highConfidence : kd_lowOrMissing;

    kd_elementsToHighlight.forEach(kd_res => {
      if (kd_res.kd_node && kd_res.kd_confidence > 0.25) {
        kd_highlightElement(kd_res.kd_node, kd_res.kd_id, kd_res.kd_confidence);
      }
    });
  }

  /**
   * Programmatically opens the sandbox drawer and scrolls the matching target card into view.
   * Applies a glowing focus visual style to highlight the discovered element card inside the list.
   */
  function kd_focusDrawerCard(kd_id) {
    const kd_drawer = document.getElementById("kd-main-drawer");
    if (kd_drawer && !kd_drawer.classList.contains("kd-open")) {
      kd_drawer.classList.add("kd-open");
      if (kd_panelSide === "left") {
        kd_drawer.style.left = "0";
        kd_drawer.style.right = "auto";
      } else {
        kd_drawer.style.right = "0";
        kd_drawer.style.left = "auto";
      }
      const kd_trigger = document.getElementById("kd-floating-trigger");
      if (kd_trigger) {
        kd_trigger.style.display = "none";
      }
    }

    document.querySelectorAll(".kd-result-card").forEach(kd_c => {
      kd_c.classList.remove("kd-card-focused");
    });

    const kd_card = document.getElementById(`kd-card-${kd_id}`);
    if (kd_card) {
      kd_card.classList.add("kd-card-focused");
      kd_card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      
      kd_card.style.animation = "none";
      void kd_card.offsetWidth;
      kd_card.style.animation = "kd-card-glow 1.5s ease-out";

      /**
       * Clear the focused visual highlight state after 2 seconds.
       * Prevents the list card from staying permanently glowing after selection actions.
       */
      setTimeout(() => {
        kd_card.classList.remove("kd-card-focused");
      }, 2000);
    }
  }

  /**
   * Triggers a high-visibility glowing visual pulse on the specified webpage element and its badge.
   * Temporarily shifts the highlight color to draw developer attention, hides other active highlights to avoid clutter,
   * and smoothly scrolls the target element to the viewport center.
   */
  function kd_flashPageHighlight(kd_id) {
    const kd_res = kd_globalLastResultsList.find(r => r.kd_id === kd_id);
    if (!kd_res || !kd_res.kd_node) {
      return;
    }

    /**
     * Temporarily clear outlines and hide badges for all other active results to avoid overlap clutter.
     * This guarantees developers see precisely which node is targeted, even in densely packed or stacked layout trees.
     */
    kd_globalLastResultsList.forEach(kd_other => {
      if (kd_other.kd_id !== kd_id && kd_other.kd_node) {
        kd_other.kd_node.style.outline = "";
        kd_other.kd_node.style.outlineOffset = "";
        kd_other.kd_node.style.boxShadow = "";
        
        const kd_otherBadge = document.querySelector(`.kd-badge-${kd_other.kd_id}`);
        if (kd_otherBadge) {
          kd_otherBadge.style.display = "none";
        }
      }
    });

    const kd_node = kd_res.kd_node;
    const kd_badge = document.querySelector(`.kd-badge-${kd_id}`);

    const kd_origOutline = kd_node.style.outline;
    const kd_origBoxShadow = kd_node.style.boxShadow;
    let kd_origBadgeBg = "";
    if (kd_badge) {
      kd_origBadgeBg = kd_badge.style.backgroundColor;
      kd_badge.style.display = "block";
    }

    kd_node.style.outline = "4px solid #a78bfa";
    kd_node.style.boxShadow = "0 0 25px rgba(167, 139, 250, 0.9)";
    if (kd_badge) {
      kd_badge.style.backgroundColor = "#a78bfa";
      kd_badge.style.transform = "scale(1.2)";
      kd_badge.style.boxShadow = "0 0 15px rgba(167, 139, 250, 0.8)";
    }

    kd_node.scrollIntoView({ behavior: "smooth", block: "center" });

    setTimeout(() => {
      /**
       * Restore original visual outlines and display visibility properties for active tab elements.
       * Brings back all neighboring indicators smoothly to maintain environmental context.
       */
      const kd_activeList = kd_activeResultsTab === "high"
        ? kd_globalLastResultsList.filter(r => r.kd_node && r.kd_confidence >= 0.75)
        : kd_globalLastResultsList.filter(r => r.kd_node && r.kd_confidence < 0.75);

      kd_globalLastResultsList.forEach(kd_other => {
        if (kd_other.kd_node) {
          if (kd_activeList.includes(kd_other) && kd_other.kd_id !== kd_id) {
            if (kd_other.kd_confidence > 0.25) {
              kd_other.kd_node.style.outline = "3px dashed #28a745";
              kd_other.kd_node.style.outlineOffset = "3px";
              kd_other.kd_node.style.boxShadow = "0 0 15px rgba(40, 167, 69, 0.6)";
            }
            const kd_otherBadge = document.querySelector(`.kd-badge-${kd_other.kd_id}`);
            if (kd_otherBadge) {
              kd_otherBadge.style.display = "block";
            }
          }
        }
      });

      if (kd_node.isConnected) {
        kd_node.style.outline = kd_origOutline;
        kd_node.style.boxShadow = kd_origBoxShadow;
      }
      if (kd_badge && kd_badge.isConnected) {
        kd_badge.style.backgroundColor = kd_origBadgeBg;
        kd_badge.style.transform = "scale(1.0)";
        kd_badge.style.boxShadow = "0 2px 5px rgba(0,0,0,0.2)";
      }
    }, 1200);
  }

  /**
   * Intercepts capture phase page element clicks to trigger drawer card focuses in parallel.
   * Identifies whether the click target resides within active tab highlighted elements.
   */
  function kd_handlePageElementClick(kd_event) {
    if (kd_event.target.closest("#kd-main-drawer") || kd_event.target.closest("#kd-floating-trigger") || kd_event.target.closest(".kd-healer-highlight-badge")) {
      return;
    }

    const kd_activeList = kd_activeResultsTab === "high"
      ? kd_globalLastResultsList.filter(r => r.kd_node && r.kd_confidence >= 0.75)
      : kd_globalLastResultsList.filter(r => r.kd_node && r.kd_confidence < 0.75);

    const kd_foundMatch = kd_activeList.find(r => r.kd_node && (r.kd_node === kd_event.target || r.kd_node.contains(kd_event.target)));

    if (kd_foundMatch) {
      kd_focusDrawerCard(kd_foundMatch.kd_id);
      kd_flashPageHighlight(kd_foundMatch.kd_id);
    }
  }

  function kd_renderResults(kd_resultsList) {
    const kd_body = document.getElementById("kd-drawer-body");
    if (!kd_body) return;
    kd_syncHighlights();
    kd_body.textContent = "";
    kd_resultsList.sort((kd_a, kd_b) => kd_b.kd_confidence - kd_a.kd_confidence);

    const kd_highConfidence = kd_resultsList.filter(r => r.kd_node && r.kd_confidence >= 0.75);
    const kd_lowOrMissing = kd_resultsList.filter(r => !r.kd_node || r.kd_confidence < 0.75);

    /**
     * Create sleek Results Tab Headers.
     */
    const kd_tabsContainer = document.createElement("div");
    kd_tabsContainer.className = "kd-tabs-container";

    const kd_tabVerified = document.createElement("div");
    kd_tabVerified.className = `kd-tab-header ${kd_activeResultsTab === "high" ? "kd-active" : ""}`;
    kd_tabVerified.textContent = `VERIFIED (${kd_highConfidence.length})`;
    kd_tabVerified.addEventListener("click", () => {
      kd_activeResultsTab = "high";
      kd_renderResults(kd_resultsList);
    });

    const kd_tabHeuristics = document.createElement("div");
    kd_tabHeuristics.className = `kd-tab-header ${kd_activeResultsTab === "low" ? "kd-active" : ""}`;
    kd_tabHeuristics.textContent = `UNRESOLVED / HEURISTIC (${kd_lowOrMissing.length})`;
    kd_tabHeuristics.addEventListener("click", () => {
      kd_activeResultsTab = "low";
      kd_renderResults(kd_resultsList);
    });

    kd_tabsContainer.appendChild(kd_tabVerified);
    kd_tabsContainer.appendChild(kd_tabHeuristics);
    kd_body.appendChild(kd_tabsContainer);

    const kd_scrollContainer = document.createElement("div");
    kd_scrollContainer.style.cssText = "flex:1; overflow-y:auto; margin-bottom:20px;";
    kd_body.appendChild(kd_scrollContainer);

    const kd_elementsToRender = kd_activeResultsTab === "high" ? kd_highConfidence : kd_lowOrMissing;

    kd_elementsToRender.forEach(kd_res => {
      const kd_scorePercent = Math.round(kd_res.kd_confidence * 100);
      const kd_isHigh = kd_res.kd_confidence > 0.4;
      const kd_isSaved = kd_sandboxVerifiedFingerprints.has(kd_res.kd_id);

      const kd_desc = kd_res.kd_node 
        ? `<${kd_res.kd_node.tagName.toLowerCase()} class="${Array.from(kd_res.kd_node.classList).join(" ")}">`
        : "Not discovered in DOM";

      const kd_card = document.createElement("div");
      kd_card.className = "kd-result-card";
      kd_card.id = `kd-card-${kd_res.kd_id}`;

      kd_card.addEventListener("click", (kd_ev) => {
        if (kd_ev.target.closest(".kd-btn-action") || kd_ev.target.closest(".kd-ai-dot")) {
          return;
        }
        kd_flashPageHighlight(kd_res.kd_id);
      });

      const kd_cardHeader = document.createElement("div");
      kd_cardHeader.className = "kd-result-header";

      const kd_cardId = document.createElement("div");
      kd_cardId.className = "kd-result-id";
      kd_cardId.textContent = kd_res.kd_id;

      const kd_scoreWrapper = document.createElement("div");
      kd_scoreWrapper.style.cssText = "display:flex; align-items:center; gap:8px;";

      const kd_cardScore = document.createElement("div");
      kd_cardScore.className = `kd-result-score ${kd_isHigh ? 'kd-score-high' : 'kd-score-low'}`;
      kd_cardScore.textContent = `${kd_scorePercent}% Match`;
      kd_scoreWrapper.appendChild(kd_cardScore);

      if (kd_aiValidationResults.has(kd_res.kd_id)) {
        const kd_isValid = kd_aiValidationResults.get(kd_res.kd_id).valid;
        const kd_dot = document.createElement("span");
        kd_dot.className = "kd-ai-dot";
        if (kd_isValid) {
          kd_dot.classList.add("kd-ai-verified");
          kd_dot.title = "AI Verified: Concept matches perfectly!";
        } else {
          kd_dot.classList.add("kd-ai-warning");
          kd_dot.title = "AI Warning: Concept Mismatch!";
        }
        kd_scoreWrapper.appendChild(kd_dot);
      }

      kd_cardHeader.appendChild(kd_cardId);
      kd_cardHeader.appendChild(kd_scoreWrapper);

      const kd_cardDetails = document.createElement("div");
      kd_cardDetails.className = "kd-result-details";
      kd_cardDetails.title = kd_desc;
      kd_cardDetails.textContent = kd_desc;

      const kd_actionRow = document.createElement("div");
      kd_actionRow.className = "kd-action-row";

      let kd_saveBtn;
      if (kd_res.kd_node) {
        kd_saveBtn = document.createElement("button");
        kd_saveBtn.id = `kd-save-btn-${kd_res.kd_id}`;
        
        const kd_hasAiValid = kd_aiValidationResults.has(kd_res.kd_id) && kd_aiValidationResults.get(kd_res.kd_id).valid;
        if (kd_isSaved) {
          if (kd_hasAiValid) {
            kd_saveBtn.className = "kd-btn-action kd-btn-save-ai-verified";
            kd_saveBtn.textContent = "✔ Verified & Saved";
          } else {
            kd_saveBtn.className = "kd-btn-action kd-btn-save-heuristic";
            kd_saveBtn.textContent = "✔ Saved";
          }
        } else {
          kd_saveBtn.className = "kd-btn-action";
          kd_saveBtn.textContent = "Save";
        }
      } else {
        kd_saveBtn = document.createElement("button");
        kd_saveBtn.className = "kd-btn-action";
        kd_saveBtn.style.cssText = "border-color:#ef4444; color:#ef4444;";
        kd_saveBtn.disabled = true;
        kd_saveBtn.textContent = "Missing";
      }

      const kd_isCurrentlyPicking = kd_activeManualPickId === kd_res.kd_id;
      const kd_pickBtn = document.createElement("button");
      kd_pickBtn.className = `kd-btn-action ${kd_isCurrentlyPicking ? 'kd-btn-pulse-amber' : ''}`;
      kd_pickBtn.id = `kd-pick-btn-${kd_res.kd_id}`;
      kd_pickBtn.textContent = kd_isCurrentlyPicking ? "Picking..." : "Pick Manually";

      const kd_isIntervalActive = kd_liveCatchIntervals.has(kd_res.kd_id);
      const kd_liveBtn = document.createElement("button");
      kd_liveBtn.className = `kd-btn-action ${kd_isIntervalActive ? 'kd-btn-pulse-active' : ''}`;
      kd_liveBtn.id = `kd-live-btn-${kd_res.kd_id}`;
      kd_liveBtn.textContent = kd_isIntervalActive ? "Listening..." : "Live Catch";

      kd_actionRow.appendChild(kd_saveBtn);
      kd_actionRow.appendChild(kd_pickBtn);
      kd_actionRow.appendChild(kd_liveBtn);

      kd_card.appendChild(kd_cardHeader);
      kd_card.appendChild(kd_cardDetails);
      kd_card.appendChild(kd_actionRow);
      kd_scrollContainer.appendChild(kd_card);

      kd_liveBtn.addEventListener("click", () => {
        const kd_currentlyListening = kd_liveCatchIntervals.has(kd_res.kd_id);
        if (kd_currentlyListening) {
          const kd_activeObserver = kd_liveCatchIntervals.get(kd_res.kd_id);
          if (kd_activeObserver) {
            kd_activeObserver.disconnect();
          }
          kd_liveCatchIntervals.delete(kd_res.kd_id);
          kd_liveBtn.classList.remove("kd-btn-pulse-active");
          kd_liveBtn.textContent = "Live Catch";

          if (kd_activeLiveCatchId === kd_res.kd_id) {
            kd_activeLiveCatchId = null;
            kd_lastCapturedCandidate = null;
            kd_lastCapturedScore = 0;
          }

          console.log(`%c[kd-selector-heal] Live Catch stopped for "${kd_res.kd_id}"`, "color: #ff9800;");
        } else {
          kd_liveBtn.classList.add("kd-btn-pulse-active");
          kd_liveBtn.textContent = "Listening...";
          console.log(`%c[kd-selector-heal] Live Catch active: Waiting for "${kd_res.kd_id}" to appear...`, "color: #007bff; font-weight: bold;");
          console.log(`%c[kd-selector-heal Tips] Hold Ctrl+Shift to click and lock, or press Ctrl+Shift+Z to snap last disappeared subtree.`, "color: #7c3aed;");

          kd_activeLiveCatchId = kd_res.kd_id;
          kd_lastCapturedCandidate = null;
          kd_lastCapturedScore = 0;
          kd_attachGlobalKeyboardInterceptors();

          const kd_observer = new MutationObserver((kd_mutations) => {
            const kd_parsed = kd_parseSelector(kd_res.kd_oldSelector);
            const kd_config = { 
              kd_expectations: { 
                kd_tagName: kd_parsed.kd_tagName, 
                kd_keywords: kd_parsed.kd_keywords,
                kd_isEditor: kd_res.kd_id.toLowerCase().includes("editor")
              },
              kd_relations: {
                kd_parentContainerSelector: kd_parsed && kd_parsed.kd_parentContainerSelector ? kd_parsed.kd_parentContainerSelector : ""
              }
            };

            const kd_candidates = kd_findCandidates(document, kd_config);
            
            kd_mutations.forEach(kd_mutation => {
              kd_mutation.addedNodes.forEach(kd_node => {
                if (kd_node.nodeType === Node.ELEMENT_NODE) {
                  const kd_subCandidates = kd_traverseSubtree(kd_node, kd_config.kd_expectations, [], true);
                  kd_candidates.push(...kd_subCandidates);
                }
              });
            });

            const kd_removedCandidates = [];
            kd_mutations.forEach(kd_mutation => {
              kd_mutation.removedNodes.forEach(kd_node => {
                if (kd_node.nodeType === Node.ELEMENT_NODE) {
                  const kd_subCandidates = kd_traverseSubtree(kd_node, kd_config.kd_expectations, [], true);
                  kd_removedCandidates.push(...kd_subCandidates);
                }
              });
            });

            let kd_best = null;
            let kd_highestScore = 0.0;

            kd_candidates.forEach(kd_c => {
              const { kd_confidence } = kd_scoreNode(kd_c, kd_config);
              if (kd_confidence > kd_highestScore) {
                kd_highestScore = kd_confidence;
                kd_best = kd_c;
              }
            });

            let kd_bestRemoved = null;
            let kd_highestRemovedScore = 0.0;

            kd_removedCandidates.forEach(kd_c => {
              const { kd_confidence } = kd_scoreNode(kd_c, kd_config);
              if (kd_confidence > kd_highestRemovedScore) {
                kd_highestRemovedScore = kd_confidence;
                kd_bestRemoved = kd_c;
              }
            });

            if (kd_bestRemoved && kd_highestRemovedScore >= 0.40) {
              kd_lastCapturedCandidate = kd_bestRemoved;
              kd_lastCapturedScore = kd_highestRemovedScore;
              console.log(
                `%c[kd-selector-heal Live Catch] Observers cached disappearing element inside removed subtree! "${kd_res.kd_id}" ready for Snap Last (Confidence: ${(kd_highestRemovedScore * 100).toFixed(0)}%)`,
                "color: #a78bfa; font-weight: bold;"
              );
            }

            if (kd_best && kd_highestScore >= 0.40) {
              kd_finalizeElementCapture(kd_res, kd_best, kd_highestScore, kd_observer, kd_resultsList);
            }
          });

          kd_observer.observe(document.body, {
            childList: true,
            subtree: true
          });

          kd_liveCatchIntervals.set(kd_res.kd_id, kd_observer);
        }
      });

      if (kd_res.kd_node && kd_saveBtn) {
        kd_saveBtn.addEventListener("click", () => {
          const kd_currentlySaved = kd_sandboxVerifiedFingerprints.has(kd_res.kd_id);
          const kd_hasAiValid = kd_aiValidationResults.has(kd_res.kd_id) && kd_aiValidationResults.get(kd_res.kd_id).valid;
          
          if (kd_currentlySaved) {
            kd_sandboxVerifiedFingerprints.delete(kd_res.kd_id);
            kd_saveBtn.className = "kd-btn-action";
            kd_saveBtn.textContent = "Save";
          } else {
            kd_sandboxVerifiedFingerprints.set(kd_res.kd_id, {
              kd_node: kd_res.kd_node,
              kd_oldSelector: kd_res.kd_oldSelector
            });
            if (kd_hasAiValid) {
              kd_saveBtn.className = "kd-btn-action kd-btn-save-ai-verified";
              kd_saveBtn.textContent = "✔ Verified & Saved";
            } else {
              kd_saveBtn.className = "kd-btn-action kd-btn-save-heuristic";
              kd_saveBtn.textContent = "✔ Saved";
            }
          }
          kd_updateCartBadge();
        });
      }

      kd_pickBtn.addEventListener("click", () => {
        const kd_isCurrentlyPicking = kd_activeManualPickId === kd_res.kd_id;
        if (kd_isCurrentlyPicking) {
          if (kd_activeManualPickHandler) {
            document.removeEventListener("click", kd_activeManualPickHandler, true);
          }
          document.body.classList.remove("kd-picking-mode");
          kd_activeManualPickId = null;
          kd_activeManualPickHandler = null;
          kd_renderResults(kd_resultsList);
          console.log(`%c[kd-selector-heal] Manual picking cancelled for "${kd_res.kd_id}"`, "color: #ff9800;");
        } else {
          if (kd_activeManualPickId && kd_activeManualPickHandler) {
            document.removeEventListener("click", kd_activeManualPickHandler, true);
          }

          document.body.classList.add("kd-picking-mode");
          kd_activeManualPickId = kd_res.kd_id;

          const kd_clickHandler = (kd_event) => {
            /**
             * Bypass picking clicks inside our own visual dialog elements.
             * This allows interacting with drawer controls without deactivating picking mode.
             */
            if (kd_event.target.closest("#kd-main-drawer") || kd_event.target.closest("#kd-floating-trigger")) {
              return;
            }

            kd_event.preventDefault();
            kd_event.stopPropagation();
            
            document.body.classList.remove("kd-picking-mode");
            document.removeEventListener("click", kd_clickHandler, true);

            if (kd_activeManualPickId === kd_res.kd_id) {
              kd_activeManualPickId = null;
              kd_activeManualPickHandler = null;
            }

            let kd_pickedNode = kd_event.target;
            const kd_parsed = kd_parseSelector(kd_res.kd_oldSelector);
            if (kd_parsed && kd_parsed.kd_tagName) {
              kd_pickedNode = kd_resolveTargetElement(kd_pickedNode, kd_parsed.kd_tagName);
            }

            console.log(`%c[kd-selector-heal] Picked Element for "${kd_res.kd_id}":`, "color: #28a745;", kd_pickedNode);

            kd_sandboxVerifiedFingerprints.set(kd_res.kd_id, {
              kd_node: kd_pickedNode,
              kd_oldSelector: kd_res.kd_oldSelector
            });

            kd_highlightElement(kd_pickedNode, kd_res.kd_id, 1.0);
            kd_updateCartBadge();

            kd_res.kd_node = kd_pickedNode;
            kd_res.kd_confidence = 1.0;
            kd_renderResults(kd_resultsList);
          };

          kd_activeManualPickHandler = kd_clickHandler;
          document.addEventListener("click", kd_clickHandler, true);
          kd_renderResults(kd_resultsList);
        }
      });
    });

    const kd_aiVerifyBtn = document.createElement("button");
    kd_aiVerifyBtn.className = "kd-btn-primary";
    kd_aiVerifyBtn.id = "kd-ai-verify-btn";
    kd_aiVerifyBtn.style.cssText = "background: linear-gradient(135deg, #7c3aed, #4f46e5); box-shadow: 0 4px 15px rgba(124, 58, 237, 0.3); margin-bottom: 10px;";
    kd_aiVerifyBtn.textContent = "AI SEMANTIC VERIFY";

    kd_aiVerifyBtn.addEventListener("click", async () => {
      const kd_apiKey = (localStorage.getItem("kd_gemini_api_key") || "").trim();
      if (!kd_apiKey) {
        alert("Please enter your Gemini API Key in the settings first.");
        return;
      }

      const kd_itemsToValidate = kd_resultsList
        .filter(r => r.kd_node)
        .map(r => {
          return {
            kd_id: r.kd_id,
            kd_oldSelector: r.kd_oldSelector,
            kd_newTagName: r.kd_node.tagName.toUpperCase(),
            kd_newOuterHTML: r.kd_node.outerHTML.substring(0, 400)
          };
        });

      if (kd_itemsToValidate.length === 0) {
        alert("No matched elements to verify. Run process or pick elements first.");
        return;
      }

      kd_aiVerifyBtn.disabled = true;
      kd_aiVerifyBtn.textContent = "AI VERIFYING...";

      try {
        const kd_prompt = `
        You are the semantic validation engine for a self-healing UI automation system.
        Evaluate whether the newly discovered HTML element semantically matches the concept of the old selector.
        
        CRITICAL RULES:
        1. Functional Purpose Match: The new element MUST perform the exact same functional role as the old selector. For example, a sign-out/profile action (e.g., 'SignOutOptions' or 'profile') CANNOT be matched to a homepage navigation or a 'New chat' button. If the functional purpose has completely changed, mark it as 'valid: false'.
        2. Attribute Intent: If the old selector specifies a very specific target attribute value (like a specific URL path, an ID, or a specific role), the new element must conceptually align with that target.
        3. Focus on tag name, semantic attributes (role, aria-label, type, title), and conceptual similarity.
        
        Ignore dynamic framework noise classes (e.g., ng-tns-*, ng-star-inserted, _ngcontent-*, css-*, or short randomized hashes).
        
        Input Mappings to Validate:
        ${JSON.stringify(kd_itemsToValidate, null, 2)}
        
        You MUST respond with a JSON object where the keys are the element IDs, and the values are objects with a "valid" boolean field.
        Example Response format:
        {
          "SEND_BUTTON": { "valid": true },
          "UPLOAD_SPINNER": { "valid": false }
        }
        DO NOT include any Markdown formatting, backticks, or text explanations outside the JSON object.
        `;

        const kd_url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${kd_apiKey}`;
        
        let kd_attempts = 3;
        let kd_delay = 1000;
        let kd_response;
        let kd_success = false;

        for (let kd_i = 1; kd_i <= kd_attempts; kd_i++) {
          kd_aiVerifyBtn.textContent = `AI VERIFYING (Attempt ${kd_i}/${kd_attempts})...`;
          try {
            kd_response = await fetch(kd_url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{
                  parts: [{
                    text: kd_prompt
                  }]
                }],
                generationConfig: {
                  responseMimeType: "application/json"
                }
              })
            });

            if (kd_response.ok) {
              kd_success = true;
              break;
            }

            if (kd_response.status === 503 || kd_response.status === 429 || kd_response.status >= 500) {
              console.warn(`[kd-selector-heal AI] Attempt ${kd_i} failed with status ${kd_response.status}. Retrying in ${kd_delay}ms...`);
              await new Promise(r => setTimeout(r, kd_delay));
              kd_delay *= 2;
            } else {
              break;
            }
          } catch (kd_err) {
            console.warn(`[kd-selector-heal AI] Attempt ${kd_i} network error:`, kd_err);
            if (kd_i < kd_attempts) {
              await new Promise(r => setTimeout(r, kd_delay));
              kd_delay *= 2;
            } else {
              throw kd_err;
            }
          }
        }

        if (!kd_success) {
          const kd_statusText = kd_response ? `HTTP status ${kd_response.status}` : "Network error";
          throw new Error(`API returned ${kd_statusText} after ${kd_attempts} attempts. Please try again in a few seconds.`);
        }

        const kd_data = await kd_response.json();
        let kd_textResult = (kd_data.candidates[0].content.parts[0].text || "").trim();
        
        /**
         * Clean up any potential markdown code blocks (e.g. ```json ... ```) 
         * to ensure robust JSON parsing even if the model ignores the responseMimeType config.
         */
        kd_textResult = kd_textResult.replace(/^```(?:json)?\s*|```\s*$/gi, "").trim();
        const kd_jsonResult = JSON.parse(kd_textResult);

        Object.keys(kd_jsonResult).forEach(kd_id => {
          const kd_isValid = !!kd_jsonResult[kd_id].valid;
          kd_aiValidationResults.set(kd_id, { valid: kd_isValid });
          
          if (kd_isValid) {
            const kd_res = kd_resultsList.find(r => r.kd_id === kd_id);
            if (kd_res) {
              kd_sandboxVerifiedFingerprints.set(kd_res.kd_id, {
                kd_node: kd_res.kd_node,
                kd_oldSelector: kd_res.kd_oldSelector
              });
            }
          }
        });

        kd_updateCartBadge();
        kd_renderResults(kd_resultsList);
        alert("AI Semantic Verification Completed!");

      } catch (kd_err) {
        console.error("[kd-selector-heal AI Verification Error]:", kd_err);
        alert(`AI Verification failed: ${kd_err.message}`);
      } finally {
        kd_aiVerifyBtn.disabled = false;
        kd_aiVerifyBtn.textContent = "AI SEMANTIC VERIFY";
      }
    });

    const kd_exportBtn = document.createElement("button");
    kd_exportBtn.className = "kd-btn-primary";
    kd_exportBtn.id = "kd-export-all-btn";
    kd_exportBtn.style.cssText = "background: linear-gradient(135deg, #10b981, #059669); box-shadow: 0 4px 15px rgba(16, 165, 129, 0.3);";
    kd_exportBtn.textContent = "SAVE & EXPORT CONFIG";
    kd_exportBtn.addEventListener("click", kd_exportConfig);

    kd_body.appendChild(kd_aiVerifyBtn);
    kd_body.appendChild(kd_exportBtn);
  }

  /**
   * Fully uninstalls the Developer Sandbox Widget from the current web page.
   * Safely disconnects observers, removes event interceptors, deletes injected styles,
   * clears temporary UI overlays, and restores the DOM to its pristine state.
   */
  function kd_destroySandboxWidget() {
    kd_liveCatchIntervals.forEach(kd_observer => {
      if (kd_observer) {
        kd_observer.disconnect();
      }
    });
    kd_liveCatchIntervals.clear();

    document.removeEventListener("keydown", kd_handleGlobalKeyboardShortcuts);
    document.removeEventListener("keyup", kd_handleGlobalKeyboardRelease);
    window.removeEventListener("blur", kd_handleGlobalWindowBlur);
    kd_globalKeydownHandlerAttached = false;

    document.removeEventListener("click", kd_handleGlobalPickingClick, true);
    if (kd_activeManualPickId && kd_activeManualPickHandler) {
      document.removeEventListener("click", kd_activeManualPickHandler, true);
    }
    kd_activeManualPickId = null;
    kd_activeManualPickHandler = null;

    document.removeEventListener("click", kd_handlePageElementClick, true);
    document.body.classList.remove("kd-picking-mode");

    document.querySelectorAll(".kd-healer-highlight-badge").forEach(kd_badge => kd_badge.remove());
    if (kd_globalLastResultsList) {
      kd_globalLastResultsList.forEach(kd_res => {
        if (kd_res.kd_node) {
          kd_res.kd_node.style.outline = "";
          kd_res.kd_node.style.outlineOffset = "";
          kd_res.kd_node.style.boxShadow = "";
        }
      });
    }

    const kd_trigger = document.getElementById("kd-floating-trigger");
    if (kd_trigger) {
      kd_trigger.remove();
    }
    const kd_drawer = document.getElementById("kd-main-drawer");
    if (kd_drawer) {
      kd_drawer.remove();
    }
    const kd_overlay = document.getElementById("kd-loader-overlay");
    if (kd_overlay) {
      kd_overlay.remove();
    }

    const kd_styles = document.getElementById("kd-sandbox-styles");
    if (kd_styles) {
      kd_styles.remove();
    }
    const kd_font = document.getElementById("kd-font-link");
    if (kd_font) {
      kd_font.remove();
    }

    console.log(
      "%c[kd-selector-heal Sandbox Widget uninstalled successfully!] %cPage has been restored to its original state.",
      "color: #ef4444; font-weight: bold; font-size: 13px;",
      "color: #333; font-size: 13px;"
    );
  }

  window.kd_destroySandboxWidget = kd_destroySandboxWidget;

  /**
   * Builds the principal glassmorphic visual drawer modal on the page.
   */
  function kd_createDrawer() {
    if (document.getElementById("kd-main-drawer")) return;
    const kd_drawer = document.createElement("div");
    kd_drawer.id = "kd-main-drawer";
    kd_drawer.className = "kd-root";

    const kd_sideToggleTab = document.createElement("div");
    kd_sideToggleTab.id = "kd-side-toggle-tab";
    kd_sideToggleTab.className = "kd-side-toggle-tab";
    kd_drawer.appendChild(kd_sideToggleTab);
    
    kd_sideToggleTab.addEventListener("click", (kd_ev) => {
      kd_ev.preventDefault();
      kd_ev.stopPropagation();
      kd_togglePanelSide();
    });

    const kd_header = document.createElement("div");
    kd_header.className = "kd-drawer-header";
    const kd_title = document.createElement("div");
    kd_title.className = "kd-drawer-title";
    kd_title.textContent = "kd-selector-heal Platform";

    const kd_actionsWrapper = document.createElement("div");
    kd_actionsWrapper.style.cssText = "display:flex; gap:12px; align-items:center;";

    const kd_powerBtn = document.createElement("div");
    kd_powerBtn.className = "kd-close-btn";
    kd_powerBtn.id = "kd-power-off-drawer";
    kd_powerBtn.title = "Turn Off Sandbox Widget";

    const kd_powerSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    kd_powerSvg.setAttribute("width", "20");
    kd_powerSvg.setAttribute("height", "20");
    kd_powerSvg.setAttribute("viewBox", "0 0 24 24");
    kd_powerSvg.setAttribute("fill", "none");
    kd_powerSvg.setAttribute("stroke", "#ef4444");
    kd_powerSvg.setAttribute("stroke-width", "2");

    const kd_powerPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_powerPath.setAttribute("d", "M18.36 6.64a9 9 0 1 1-12.73 0M12 2v10");
    kd_powerSvg.appendChild(kd_powerPath);
    kd_powerBtn.appendChild(kd_powerSvg);

    const kd_closeBtn = document.createElement("div");
    kd_closeBtn.className = "kd-close-btn";
    kd_closeBtn.id = "kd-close-drawer";

    const kd_closeSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    kd_closeSvg.setAttribute("width", "20");
    kd_closeSvg.setAttribute("height", "20");
    kd_closeSvg.setAttribute("viewBox", "0 0 24 24");
    kd_closeSvg.setAttribute("fill", "none");
    kd_closeSvg.setAttribute("stroke", "currentColor");
    kd_closeSvg.setAttribute("stroke-width", "2");

    const kd_closePath1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_closePath1.setAttribute("d", "M18 6L6 18");
    const kd_closePath2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_closePath2.setAttribute("d", "M6 6l12 12");

    kd_closeSvg.appendChild(kd_closePath1);
    kd_closeSvg.appendChild(kd_closePath2);
    kd_closeBtn.appendChild(kd_closeSvg);

    const kd_rescanBtn = document.createElement("div");
    kd_rescanBtn.className = "kd-close-btn";
    kd_rescanBtn.id = "kd-rescan-drawer";
    kd_rescanBtn.title = "Rescan Selectors";

    const kd_rescanSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    kd_rescanSvg.setAttribute("width", "20");
    kd_rescanSvg.setAttribute("height", "20");
    kd_rescanSvg.setAttribute("viewBox", "0 0 24 24");
    kd_rescanSvg.setAttribute("fill", "none");
    kd_rescanSvg.setAttribute("stroke", "#818cf8");
    kd_rescanSvg.setAttribute("stroke-width", "2");

    const kd_rescanPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_rescanPath.setAttribute("d", "M23 4v6h-6M20.49 15a9 9 0 1 1-2.12-9.36L23 10");
    kd_rescanSvg.appendChild(kd_rescanPath);
    kd_rescanBtn.appendChild(kd_rescanSvg);

    kd_rescanBtn.addEventListener("click", () => {
      kd_handleStartScanAction();
    });

    kd_actionsWrapper.appendChild(kd_rescanBtn);
    kd_actionsWrapper.appendChild(kd_powerBtn);
    kd_actionsWrapper.appendChild(kd_closeBtn);

    kd_header.appendChild(kd_title);
    kd_header.appendChild(kd_actionsWrapper);

    const kd_body = document.createElement("div");
    kd_body.className = "kd-form-section";
    kd_body.id = "kd-drawer-body";

    // Gemini API Key Input
    const kd_apiKeyContainer = document.createElement("div");
    kd_apiKeyContainer.style.cssText = "margin-bottom: 20px;";
    
    const kd_keyLabel = document.createElement("label");
    kd_keyLabel.className = "kd-label";
    kd_keyLabel.textContent = "GEMINI API KEY";
    
    const kd_keyInput = document.createElement("input");
    kd_keyInput.type = "password";
    kd_keyInput.className = "kd-textarea";
    kd_keyInput.style.cssText = "height: 38px; margin-bottom: 5px; padding: 8px 12px; font-size: 13px;";
    kd_keyInput.placeholder = "Enter gemini-2.5-flash API key...";
    kd_keyInput.value = localStorage.getItem("kd_gemini_api_key") || "";
    
    kd_keyInput.addEventListener("input", () => {
      localStorage.setItem("kd_gemini_api_key", kd_keyInput.value.trim());
    });
    
    kd_apiKeyContainer.appendChild(kd_keyLabel);
    kd_apiKeyContainer.appendChild(kd_keyInput);
    kd_body.appendChild(kd_apiKeyContainer);

    const kd_lbl1 = document.createElement("label");
    kd_lbl1.className = "kd-label";
    kd_lbl1.textContent = "PASTE SELECTORS OBJECT";

    const kd_textarea = document.createElement("textarea");
    kd_textarea.className = "kd-textarea";
    kd_textarea.id = "kd-selectors-textarea";
    kd_textarea.placeholder = "SELECTORS: {\n  EDITOR: '.ql-editor',\n  SEND_BUTTON: 'button.send-button'\n}";

    const kd_orDiv = document.createElement("div");
    kd_orDiv.className = "kd-label";
    kd_orDiv.style.cssText = "text-align:center; margin-bottom:10px;";
    kd_orDiv.textContent = "OR";

    const kd_uploadTrigger = document.createElement("label");
    kd_uploadTrigger.className = "kd-file-upload-btn";
    kd_uploadTrigger.id = "kd-upload-trigger";

    const kd_uploadSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    kd_uploadSvg.setAttribute("width", "24");
    kd_uploadSvg.setAttribute("height", "24");
    kd_uploadSvg.setAttribute("viewBox", "0 0 24 24");
    kd_uploadSvg.setAttribute("fill", "none");
    kd_uploadSvg.setAttribute("stroke", "#a78bfa");
    kd_uploadSvg.setAttribute("stroke-width", "2");
    kd_uploadSvg.style.cssText = "margin: 0 auto 8px; display:block;";

    const kd_uploadPath1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_uploadPath1.setAttribute("d", "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4");
    const kd_uploadPath2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_uploadPath2.setAttribute("d", "M17 8l-5-5-5 5");
    const kd_uploadPath3 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    kd_uploadPath3.setAttribute("d", "M12 3v12");
    kd_uploadSvg.appendChild(kd_uploadPath1);
    kd_uploadSvg.appendChild(kd_uploadPath2);
    kd_uploadSvg.appendChild(kd_uploadPath3);

    const kd_uploadSpan = document.createElement("span");
    kd_uploadSpan.style.cssText = "font-size:13px; font-weight:600; color:#a78bfa;";
    kd_uploadSpan.textContent = "UPLOAD SELECTORS FILE";

    const kd_fileInput = document.createElement("input");
    kd_fileInput.type = "file";
    kd_fileInput.id = "kd-selectors-file";
    kd_fileInput.accept = ".json,.js";
    kd_fileInput.style.display = "none";

    kd_uploadTrigger.appendChild(kd_uploadSvg);
    kd_uploadTrigger.appendChild(kd_uploadSpan);
    kd_uploadTrigger.appendChild(kd_fileInput);

    const kd_scanBtn = document.createElement("button");
    kd_scanBtn.className = "kd-btn-primary";
    kd_scanBtn.id = "kd-start-scan-btn";
    kd_scanBtn.textContent = "START PROCESS";

    kd_body.appendChild(kd_lbl1);
    kd_body.appendChild(kd_textarea);
    kd_body.appendChild(kd_orDiv);
    kd_body.appendChild(kd_uploadTrigger);
    kd_body.appendChild(kd_scanBtn);

    kd_drawer.appendChild(kd_header);
    kd_drawer.appendChild(kd_body);
    document.body.appendChild(kd_drawer);

    if (kd_panelSide === "left") {
      kd_drawer.style.right = "auto";
      kd_drawer.style.left = "-420px";
      kd_drawer.style.borderLeft = "none";
      kd_drawer.style.borderRight = "1px solid rgba(255,255,255,0.08)";
      kd_drawer.style.boxShadow = "10px 0 40px rgba(0,0,0,0.5)";
    } else {
      kd_drawer.style.left = "auto";
      kd_drawer.style.right = "-420px";
      kd_drawer.style.borderRight = "none";
      kd_drawer.style.borderLeft = "1px solid rgba(255,255,255,0.08)";
      kd_drawer.style.boxShadow = "-10px 0 40px rgba(0,0,0,0.5)";
    }

    kd_closeBtn.addEventListener("click", () => {
      kd_drawer.classList.remove("kd-open");
      if (kd_panelSide === "left") {
        kd_drawer.style.left = "-420px";
        kd_drawer.style.right = "auto";
      } else {
        kd_drawer.style.right = "-420px";
        kd_drawer.style.left = "auto";
      }
      const kd_trigger = document.getElementById("kd-floating-trigger");
      if (kd_trigger) {
        kd_trigger.style.display = "flex";
      }
    });

    kd_powerBtn.addEventListener("click", () => {
      if (confirm("Are you sure you want to turn off and completely uninstall the Developer Sandbox Widget from this page?")) {
        kd_destroySandboxWidget();
      }
    });

    kd_fileInput.addEventListener("change", (kd_ev) => {
      const kd_file = kd_ev.target.files[0];
      if (!kd_file) return;
      const kd_reader = new FileReader();
      kd_reader.onload = (kd_e) => {
        const kd_content = kd_e.target.result;
        document.getElementById("kd-selectors-textarea").value = kd_content;
      };
      kd_reader.readAsText(kd_file);
    });

    kd_scanBtn.addEventListener("click", kd_handleStartScanAction);
    kd_updateSideToggleTab();
  }

  /**
   * Initializes the visual developer sandbox engine on the current web page.
   */
  function kd_initSandboxWidget() {
    kd_injectTypography();
    kd_injectStyles();
    kd_createFloatingTrigger();
    kd_createDrawer();
    
    document.addEventListener("click", kd_handlePageElementClick, true);
    
    console.log("%c[kd-selector-heal Sandbox Widget v1.5 - Activated via Chrome Extension!]", "color: #7c3aed; font-weight: bold; font-size: 13px;");
    console.log("%cFeatures Enabled: Capturing Phase hotkey listeners (Ctrl+Shift hold), Snap Last disappeared subtrees deep scans (Ctrl+Shift+Z), Tag-based DOM Ancestors Bubbling Resolution.", "color: #10b981; font-weight: bold;");
  }

  // Bind message listeners for the extension
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "kd_init") {
      if (!document.getElementById("kd-floating-trigger")) {
        kd_initSandboxWidget();
      }
      sendResponse({ status: "success", active: true });
    } else if (message.action === "kd_destroy") {
      kd_destroySandboxWidget();
      sendResponse({ status: "success", active: false });
    } else if (message.action === "kd_status") {
      const active = !!document.getElementById("kd-floating-trigger");
      sendResponse({ active: active });
    }
    return true; // Keep channel open for async response
  });

  console.log("%c[kd-selector-heal Platform Chrome Extension Content Script Loaded]", "color: #4f46e5; font-weight: bold;");
})();
