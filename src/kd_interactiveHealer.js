/**
 * This module implements the Console Archaeologist (Interactive Healer).
 * It runs in development mode, allowing developers to bootstrap their old,
 * broken selectors on a live, updated web page, visualize the matching engine's
 * candidate predictions on-screen, manually pick elements when confidence is low,
 * and export clean, versioned fingerprint packages directly to their codebase.
 */

import { kd_parseSelector } from "./kd_selectorParser.js";
import { kd_findCandidates } from "./kd_domNavigator.js";
import { kd_scoreNode } from "./kd_domScorer.js";

/**
 * Global store to track elements discovered during the interactive phase,
 * allowing developers to export them after visual verification.
 */
const kd_interactiveDiscoveredNodes = new Map();

/**
 * Creates a visual highlighter on the live web page to help the developer
 * verify that the locator engine successfully found the correct target node.
 */
export function kd_highlightElement(kd_element, kd_label, kd_confidence) {
  if (!kd_element) {
    return;
  }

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
   * Bind a click event listener on the floating badge to focus the corresponding result card inside the sandbox widget.
   * This enhances overall bidirectional discoverability by bridging page elements to drawer entries.
   */
  kd_badge.addEventListener("click", (kd_ev) => {
    kd_ev.preventDefault();
    kd_ev.stopPropagation();
    if (typeof window.kd_focusDrawerCard === "function") {
      window.kd_focusDrawerCard(kd_label);
    }
    if (typeof window.kd_flashPageHighlight === "function") {
      window.kd_flashPageHighlight(kd_label);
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

/**
 * Activates an interactive manual selection crosshair on the screen.
 * It injects a global style override so that the crosshair cursor is strictly
 * maintained even when hovering over elements that declare custom pointer cursors.
 */
export function kd_pickElement(kd_elementId) {
  console.log(
    `%c[Resilient Locator] Manual Selector Mode activated for "${kd_elementId}". Click directly on the correct element on the web page...`,
    "color: #007bff; font-weight: bold; font-size: 12px;"
  );

  /**
   * Premium UX touch: We inject a temporary style element to force the crosshair
   * cursor globally across all elements, preventing hover CSS overrides.
   */
  const kd_style = document.createElement("style");
  kd_style.id = "kd-cursor-override";
  kd_style.textContent = "* { cursor: crosshair !important; }";
  document.head.appendChild(kd_style);

  const kd_clickHandler = (kd_event) => {
    kd_event.preventDefault();
    kd_event.stopPropagation();

    const kd_clickedElement = kd_event.target;

    /**
     * Clean up the temporary style element and remove the click listener.
     */
    const kd_styleOverride = document.getElementById("kd-cursor-override");
    if (kd_styleOverride) {
      kd_styleOverride.remove();
    }
    document.removeEventListener("click", kd_clickHandler, true);

    console.log(
      `%c✔ Manually mapped element for "${kd_elementId}":`,
      "color: #28a745; font-weight: bold;",
      kd_clickedElement
    );

    kd_interactiveDiscoveredNodes.set(kd_elementId, {
      kd_node: kd_clickedElement,
      kd_oldSelector: "manual-selection",
      kd_confidence: 1.0
    });

    kd_highlightElement(kd_clickedElement, kd_elementId, 1.0);
  };

  document.addEventListener("click", kd_clickHandler, true);
}

/**
 * Bootstraps old selectors against the current live web page DOM.
 */
export function kd_bootstrap({ kd_selectors = {} }) {
  console.clear();
  console.log(
    "%c[Resilient Locator Archaeologist Mode] %cAnalyzing current DOM...",
    "color: #28a745; font-weight: bold; font-size: 14px;",
    "color: #333; font-size: 14px;"
  );

  kd_interactiveDiscoveredNodes.clear();
  document.querySelectorAll(".kd-healer-highlight-badge").forEach(kd_el => kd_el.remove());

  const kd_keys = Object.keys(kd_selectors);
  if (kd_keys.length === 0) {
    console.warn("No selectors provided to bootstrap.");
    return;
  }

  kd_keys.forEach(kd_id => {
    const kd_oldSelector = kd_selectors[kd_id];
    console.log(`\n%cAnalyzing element ID: "${kd_id}" (Old Selector: "${kd_oldSelector}")`, "font-weight: bold; color: #007bff;");

    const kd_parsed = kd_parseSelector(kd_oldSelector);
    if (!kd_parsed) {
      console.error(`Failed to parse selector string: "${kd_oldSelector}"`);
      return;
    }

    const kd_baseConfig = {
      kd_expectations: {
        kd_tagName: kd_parsed.kd_tagName,
        kd_keywords: kd_parsed.kd_keywords,
        kd_isEditor: kd_id.toLowerCase().includes("editor")
      },
      kd_relations: {
        kd_parentContainerSelector: kd_parsed.kd_parentContainerSelector || ""
      }
    };

    const kd_candidates = kd_findCandidates(document, kd_baseConfig);
    console.log(`Found ${kd_candidates.length} potential structural candidates.`);

    let kd_bestCandidate = null;
    let kd_highestScore = 0.0;

    kd_candidates.forEach(kd_cand => {
      const { kd_confidence } = kd_scoreNode(kd_cand, kd_baseConfig);
      if (kd_confidence > kd_highestScore) {
        kd_highestScore = kd_confidence;
        kd_bestCandidate = kd_cand;
      }
    });

    if (kd_bestCandidate && kd_highestScore > 0.25) {
      console.log(
        `%c✔ Success! Matched candidate for "${kd_id}" with ${(kd_highestScore * 100).toFixed(0)}% confidence.`,
        "color: #28a745; font-weight: bold;"
      );
      
      kd_interactiveDiscoveredNodes.set(kd_id, {
        kd_node: kd_bestCandidate,
        kd_oldSelector,
        kd_confidence: kd_highestScore
      });

      kd_highlightElement(kd_bestCandidate, kd_id, kd_highestScore);
    } else {
      console.warn(
        `%c✘ Failed to map a highly confident candidate for "${kd_id}". Run \`kd_interactiveHealer.kd_pickElement('${kd_id}')\` to map it manually.`,
        "color: #dc3545; font-weight: bold;"
      );
    }
  });

  console.log(
    "\n%cVerification complete! If any highlight is missing or incorrect, run `kd_interactiveHealer.kd_pickElement('ID')` to map manually. When done, call `kd_interactiveHealer.kd_exportConfig()`.",
    "color: #28a745; font-weight: bold; font-size: 12px;"
  );
}

/**
 * Learns the complete fingerprint signatures of a live DOM element and compiles
 * a ready-to-use registration configuration object.
 */
/**
 * Generates a clean, dynamic-free CSS selector for a resolved DOM element.
 * Excludes framework-specific dynamic classes to prevent brittle selectors.
 */
/**
 * Generates a clean, dynamic-free CSS selector for a resolved DOM element.
 * Recursively ascends up to 3 levels to build a highly stable parent-child path.
 * Excludes framework-specific dynamic classes to prevent brittle selectors.
 */
export function kd_generateNewSelector(kd_element) {
  if (!kd_element) {
    return "";
  }
  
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
      const kd_isDynamic = /ng-tns-|ng-star-inserted|_ngcontent-|css-|[0-9]{5,}|^ng-(untouched|touched|pristine|dirty|valid|invalid|pending)/.test(c);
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

/**
 * Learns the complete fingerprint signatures of a live DOM element and compiles
 * a ready-to-use registration configuration object.
 */
export function kd_learnElement(kd_elementId, kd_element, kd_oldSelector = "", kd_allDiscoveredNodes = null) {
  if (!kd_element) {
    return null;
  }

  const kd_rect = kd_element.getBoundingClientRect();
  const kd_svg = kd_element.querySelector("svg");

  /**
   * Dynamically generate a clean new CSS selector for the resolved element
   * to save in the configuration package. Keep both old and new selectors.
   */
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

/**
 * Compiles all verified element mappings into a versioned configuration package.
 */
export function kd_exportConfig() {
  if (kd_interactiveDiscoveredNodes.size === 0) {
    console.error("No mappings available to export. Run `kd_interactiveHealer.kd_bootstrap` first.");
    return null;
  }

  const kd_nodeToIds = new Map();
  kd_interactiveDiscoveredNodes.forEach((kd_val, kd_id) => {
    if (kd_nodeToIds.has(kd_val.kd_node)) {
      kd_nodeToIds.get(kd_val.kd_node).push(kd_id);
    } else {
      kd_nodeToIds.set(kd_val.kd_node, [kd_id]);
    }
  });

  let kd_hasConflicts = false;
  kd_nodeToIds.forEach((kd_ids, kd_node) => {
    if (kd_ids.length > 1) {
      kd_hasConflicts = true;
      console.warn(
        `%c⚠ Conflict Detected! The following IDs mapped to the EXACT same DOM node: ${kd_ids.join(", ")}`,
        "color: #ff9800; font-weight: bold;"
      );
    }
  });

  const kd_fingerprintsList = [];
  kd_interactiveDiscoveredNodes.forEach((kd_val, kd_id) => {
    const kd_cfg = kd_learnElement(kd_id, kd_val.kd_node, kd_val.kd_oldSelector, kd_interactiveDiscoveredNodes);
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
  
  console.log(
    "%c[kd-selector-heal Configuration Export]",
    "color: #007bff; font-weight: bold; font-size: 14px;"
  );
  if (kd_hasConflicts) {
    console.warn("Review the conflicts warned above before deploying this package to production.");
  }
  console.log("%cCopy the JSON configuration array below:", "color: #333; font-style: italic;");
  console.log(`\n${kd_jsonString}\n`);

  return kd_jsonString;
}

const kd_interactiveHealer = {
  kd_bootstrap,
  kd_pickElement,
  kd_learnElement,
  kd_exportConfig
};

if (typeof window !== "undefined") {
  window.kd_interactiveHealer = kd_interactiveHealer;
}

export default kd_interactiveHealer;
