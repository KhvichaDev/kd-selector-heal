/**
 * This module implements the core heuristic scoring engine for our locator.
 * It evaluates candidate DOM nodes against the registered expectations of
 * the target element. To remain robust in production, the engine dynamically
 * adjusts its scoring weights, incorporates confidence-weighted relationship
 * graph proximity, and calculates confidence ratings with verbose trace reasons.
 */

/**
 * Calculates the Levenshtein distance between two strings to measure
 * text similarity. The similarity score is normalized between 0 and 1.
 * We slice both input strings to a maximum length of 250 characters to
 * prevent quadratic CPU bottlenecks and excessive memory allocations when
 * comparing large containers or text-heavy DOM subtrees.
 */
export function kd_calculateStringSimilarity(kd_str1, kd_str2) {
  const kd_s1Full = (kd_str1 || "").toLowerCase().trim();
  const kd_s2Full = (kd_str2 || "").toLowerCase().trim();

  if (kd_s1Full === kd_s2Full) {
    return 1.0;
  }
  if (!kd_s1Full || !kd_s2Full) {
    return 0.0;
  }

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
    if (kd_i > 0) {
      kd_costs[kd_s2.length] = kd_lastValue;
    }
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
export function kd_isObfuscated(kd_classes) {
  if (!kd_classes || kd_classes.length === 0) {
    return false;
  }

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

/**
 * Analyzes the structural properties of an SVG element to create a flexible
 * similarity score. This is highly resilient compared to rigid string hashing
 * because it compares physical elements (number of paths, viewBox proportions,
 * and standard tags) which are more stable across minor redesigns.
 */
export function kd_scoreSvgStructure(kd_candidateSvg, kd_expectedSvgConfig) {
  if (!kd_candidateSvg || !kd_expectedSvgConfig) {
    return 0.0;
  }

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

/**
 * Calculates physical layout proximity to already resolved sibling elements.
 * Returns a high bonus value if elements are clustered within standard UI
 * boundaries, reinforcing that relationships outlast static class changes.
 */
export function kd_calculateProximityBonus(kd_candidate, kd_siblingNode) {
  if (!kd_candidate || !kd_siblingNode || !kd_candidate.isConnected || !kd_siblingNode.isConnected) {
    return 0.0;
  }

  try {
    const kd_rect1 = kd_candidate.getBoundingClientRect();
    const kd_rect2 = kd_siblingNode.getBoundingClientRect();
    
    const kd_dx = kd_rect1.left - kd_rect2.left;
    const kd_dy = kd_rect1.top - kd_rect2.top;
    const kd_distance = Math.sqrt(kd_dx * kd_dx + kd_dy * kd_dy);

    if (kd_distance < 300) {
      return 1.0;
    }
    if (kd_distance < 800) {
      return 0.5;
    }
  } catch (kd_err) {
    /**
     * Return no bonus if elements cannot resolve client rectangles.
     */
  }

  return 0.0;
}

/**
 * Scores a candidate DOM node against registered expectations and relationships.
 * Returns an object containing the confidence score and an array of debug reasons.
 */
/**
 * Evaluates whether two tag names represent a semantic or component-level match.
 * Handles custom library abbreviations such as Angular Material aliases.
 */
export function kd_isTagMatch(kd_currentTag, kd_expectedTag) {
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
 * Scores a candidate DOM node against registered expectations and relationships.
 * Returns an object containing the confidence score and an array of debug reasons.
 */
export function kd_scoreNode(kd_node, kd_config, kd_resolvedSiblingsOrAnchors = {}, kd_skipSpatial = false) {
  if (!kd_node || !kd_config) {
    return { kd_confidence: 0.0, kd_reasons: ["Invalid inputs"] };
  }

  const { kd_expectations = {}, kd_layout = {}, kd_iconExpectations = {}, kd_relations = {} } = kd_config;
  const kd_reasons = [];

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
  
  /**
   * Evaluate the structural tag name of the candidate element.
   * If the tag does not match but represents a semantic button shift (such as
   * an anchor or container styled as a button), we relax the match multiplier
   * rather than failing immediately. If the expected tag is a highly specific
   * custom element, we register a custom tag name bonus to increase confidence.
   */
  let kd_tagMultiplier = 1.0;
  let kd_customTagBonus = 0.0;
  if (kd_expectations.kd_tagName) {
    const kd_nodeTagName = kd_node.tagName.toUpperCase();
    const kd_expectedTagName = kd_expectations.kd_tagName.toUpperCase();
    
    if (kd_nodeTagName !== kd_expectedTagName) {
      if (kd_isTagMatch(kd_nodeTagName, kd_expectedTagName)) {
        kd_tagMultiplier = 0.95;
        kd_reasons.push(`Tag fuzzy matched custom component prefix: '${kd_nodeTagName}' vs expected '${kd_expectedTagName}' (multiplier 0.95)`);
      } else {
        const kd_isButtonShift = (kd_nodeTagName === "A" || kd_nodeTagName === "DIV" || kd_nodeTagName === "SPAN") && kd_expectedTagName === "BUTTON";
        if (kd_isButtonShift) {
          kd_tagMultiplier = 0.5;
          kd_reasons.push("Tag mismatch but semantically mapped as DIV/SPAN/A button shift: multiplier 0.5");
        } else {
          return { kd_confidence: 0.0, kd_reasons: ["Critical Tag name mismatch"] };
        }
      }
    } else {
      kd_reasons.push("Tag match success (+0.20 potential)");
      if (kd_expectedTagName.includes("-")) {
        kd_customTagBonus = 0.40;
        kd_reasons.push("Custom element tag match bonus (+0.40)");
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
  let kd_weightLayout = 0.05;
  let kd_weightProximity = 0.05;

  const kd_candidateClasses = Array.from(kd_node.classList);
  const kd_classesObfuscated = kd_isObfuscated(kd_candidateClasses);

  let kd_useKeywords = true;
  if (kd_classesObfuscated) {
    kd_useKeywords = false;
    kd_reasons.push("Obfuscated class list detected: ignored class keywords to prevent false positives");
  }

  const kd_ariaLabel = kd_node.getAttribute("aria-label") || "";
  const kd_role = kd_node.getAttribute("role") || "";
  let kd_hasPerfectAriaLabel = false;

  if (kd_expectations.kd_ariaLabel && kd_ariaLabel) {
    const kd_ariaSim = kd_calculateStringSimilarity(kd_ariaLabel, kd_expectations.kd_ariaLabel);
    if (kd_ariaSim > 0.95) {
      kd_hasPerfectAriaLabel = true;
      kd_reasons.push("Perfect aria-label match detected: adaptive weights prioritized semantic attributes");
    }
  }

  if (kd_hasPerfectAriaLabel) {
    kd_weightAttributes = 0.50;
    kd_weightTag = 0.20;
    kd_weightText = 0.12;
    kd_weightIcon = 0.03;
    kd_weightLayout = 0.08;
    kd_weightProximity = 0.07;
  } else {
    if (!kd_expectations.kd_innerText) {
      kd_weightAttributes += 0.10;
      kd_weightTag += 0.05;
      kd_weightLayout += 0.10;
      kd_weightProximity += 0.05;
      kd_weightText = 0.0;
      kd_reasons.push("No text expected: redistributed text weight to attributes, layout, proximity, and tag");
    }
    if (!kd_iconExpectations.kd_hasSvg) {
      kd_weightAttributes += 0.05;
      kd_weightTag += 0.02;
      kd_weightLayout += 0.05;
      kd_weightProximity += 0.03;
      kd_weightIcon = 0.0;
      kd_reasons.push("No SVG icon expected: redistributed icon weight to attributes, layout, proximity, and tag");
    }
  }

  if (kd_skipSpatial) {
    /**
     * If spatial layout checks are skipped during the initial base scoring run,
     * we redistribute layout and proximity weights to tag, text, and attributes.
     */
    const kd_redistributed = kd_weightLayout + kd_weightProximity;
    kd_weightTag += kd_redistributed * 0.3;
    if (kd_weightText > 0) {
      kd_weightText += kd_redistributed * 0.3;
      kd_weightAttributes += kd_redistributed * 0.4;
    } else {
      kd_weightAttributes += kd_redistributed * 0.7;
    }
    kd_weightLayout = 0.0;
    kd_weightProximity = 0.0;
  }

  let kd_scoreAccumulator = 0.0;

  kd_scoreAccumulator += kd_weightTag * kd_tagMultiplier;
  kd_scoreAccumulator += kd_customTagBonus;

  /**
   * Evaluate semantic text matching properties to determine similarity.
   */
  if (kd_expectations.kd_innerText && kd_weightText > 0) {
    const kd_candidateText = kd_node.innerText || kd_node.value || "";
    const kd_textSim = kd_calculateStringSimilarity(kd_candidateText, kd_expectations.kd_innerText);
    kd_scoreAccumulator += kd_weightText * kd_textSim;
    kd_reasons.push(`Text similarity ('${kd_candidateText.substring(0, 15)}' vs '${kd_expectations.kd_innerText.substring(0, 15)}'): +${(kd_weightText * kd_textSim).toFixed(2)}`);
  }

  /**
   * Perform semantic attribute matching and class keyword similarity checks.
   */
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

  /**
   * Class Keyword Similarity Integration (CRITICAL for bootstrap phase):
   * We parse keywords from the old selector classes and ID.
   * If these keywords match the candidate's new class tokens, it acts as a very
   * strong semantic attributes booster.
   */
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
    kd_reasons.push(`Class keyword similarity matched (${kd_classMatches}/${kd_expectations.kd_keywords.length}): ${kd_classKeywordSim.toFixed(2)}`);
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
    const kd_attrScore = kd_attrMatches / kd_attrTotal;
    kd_scoreAccumulator += kd_weightAttributes * kd_attrScore;
    kd_reasons.push(`Attribute score matches (${kd_attrMatches.toFixed(1)}/${kd_attrTotal}): +${(kd_weightAttributes * kd_attrScore).toFixed(2)}`);
  }

  /**
   * Analyze structural attributes of internal SVG nodes.
   */
  if (kd_iconExpectations.kd_hasSvg && kd_weightIcon > 0) {
    const kd_svgElement = kd_node.querySelector("svg");
    if (kd_svgElement) {
      const kd_svgScore = kd_scoreSvgStructure(kd_svgElement, kd_iconExpectations);
      kd_scoreAccumulator += kd_weightIcon * kd_svgScore;
      kd_reasons.push(`SVG icon structural match: +${(kd_weightIcon * kd_svgScore).toFixed(2)}`);
    } else {
      kd_reasons.push("Expected SVG icon but none discovered inside candidate");
    }
  }

  /**
   * Compare physical layout proportions and dimensions.
   */
  if (!kd_skipSpatial && kd_layout.kd_aspectRatio && kd_layout.kd_approximateWidth && kd_weightLayout > 0) {
    const kd_rect = kd_node.getBoundingClientRect();
    if (kd_rect.width > 0 && kd_rect.height > 0) {
      const kd_candRatio = kd_rect.width / kd_rect.height;
      const kd_ratioDiff = Math.abs(kd_candRatio - kd_layout.kd_aspectRatio);
      
      let kd_layoutScore = 0.0;
      if (kd_ratioDiff < 0.2) {
        kd_layoutScore += 0.5;
      }
      if (Math.abs(kd_rect.width - kd_layout.kd_approximateWidth) < 50) {
        kd_layoutScore += 0.5;
      }

      kd_scoreAccumulator += kd_weightLayout * kd_layoutScore;
      kd_reasons.push(`Physical layout metrics match (ratio ${kd_candRatio.toFixed(2)}): +${(kd_weightLayout * kd_layoutScore).toFixed(2)}`);
    }
  }

  /**
   * Calculate relationship graph proximity relative to siblings.
   */
  if (!kd_skipSpatial && kd_relations.kd_nearbyElements && kd_relations.kd_nearbyElements.length > 0 && kd_weightProximity > 0) {
    let kd_weightedProximitySum = 0.0;
    let kd_weightSum = 0.0;

    kd_relations.kd_nearbyElements.forEach(kd_siblingId => {
      const kd_siblingData = kd_resolvedSiblings[kd_siblingId];
      if (kd_siblingData && kd_siblingData.kd_node) {
        const kd_bonus = kd_calculateProximityBonus(kd_node, kd_siblingData.kd_node);
        const kd_confidenceMultiplier = kd_siblingData.kd_confidence || 1.0;
        kd_weightedProximitySum += kd_bonus * kd_confidenceMultiplier;
        kd_weightSum += kd_confidenceMultiplier;
      }
    });

    if (kd_weightSum > 0) {
      const kd_avgProximity = kd_weightedProximitySum / kd_weightSum;
      const kd_proximityBonus = kd_weightProximity * kd_avgProximity;
      kd_scoreAccumulator += kd_proximityBonus;
      kd_reasons.push(`Relationship graph proximity to siblings (confidence-weighted): +${kd_proximityBonus.toFixed(2)}`);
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
        kd_reasons.push(`Anchor alignment boost: candidate structurally wraps '${kd_anchorId}' (+0.35)`);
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

    if (kd_wrapBonus > 0) {
      kd_scoreAccumulator += kd_wrapBonus;
    }
    if (kd_proximityBonus > 0) {
      kd_scoreAccumulator += kd_proximityBonus;
      kd_reasons.push(`Anchor proximity boost: candidate is spatially close to resolved anchors (+${kd_proximityBonus.toFixed(2)})`);
    }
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
      kd_reasons.push(`Aria-label mismatch penalty applied (similarity: ${kd_ariaSim.toFixed(2)}) (-0.45)`);
    }
  }

  if (kd_expectations.kd_innerText && kd_expectations.kd_innerText.trim().length > 3) {
    const kd_candidateText = kd_node.innerText || kd_node.value || "";
    const kd_textSim = kd_calculateStringSimilarity(kd_candidateText, kd_expectations.kd_innerText);
    if (kd_textSim < 0.3) {
      kd_penalty += 0.45;
      kd_reasons.push(`Inner text mismatch penalty applied (similarity: ${kd_textSim.toFixed(2)}) (-0.45)`);
    }
  }

  if (kd_hasKeywordsConfigured && kd_hasCandidateClasses && kd_classKeywordSim === 0) {
    kd_penalty += 0.40;
    kd_reasons.push("Class keywords completely mismatched penalty applied (-0.40)");
  }

  // Mismatched and missing attributes are evaluated directly as part of positive attribute weight scoring to ensure symmetry.

  kd_scoreAccumulator -= kd_penalty;

  return {
    kd_confidence: Math.min(1.0, Math.max(0.0, kd_scoreAccumulator)),
    kd_reasons
  };
}
