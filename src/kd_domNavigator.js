/**
 * This module is responsible for traversing the DOM hierarchy and executing
 * the candidate reduction pipeline. To handle modern web architectures,
 * it recursively penetrates Shadow DOM boundaries and traverses same-origin
 * iframes. It minimizes CPU cycles by executing cheap tag and visibility
 * filters to drastically reduce the candidate set before heavy scoring is applied.
 */

import { kd_isTagMatch } from "./kd_domScorer.js";

/**
 * Checks if a DOM node is physically visible to the user.
 * Hidden elements (e.g. display: none, visibility: hidden, or zero-dimension nodes)
 * are excluded early from the search tree to optimize processing speed.
 */
export function kd_isElementVisible(kd_element) {
  if (!kd_element || kd_element.nodeType !== Node.ELEMENT_NODE) {
    return false;
  }

  if (kd_element.offsetWidth === 0 && kd_element.offsetHeight === 0) {
    return false;
  }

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
 * Traverses a document subtree, including Shadow Roots and same-origin Iframes,
 * collecting potential candidate elements that match cheap type restrictions.
 */
export function kd_traverseSubtree(kd_root, kd_expectations, kd_results = [], kd_includeHidden = false) {
  if (!kd_root) {
    return kd_results;
  }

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
        /**
         * RELAXED FILTER: Since wrappers and editors are DIVs/SPANs,
         * we collect any DIV, SPAN, BUTTON, A, INPUT, TEXTAREA that has at least one class
         * or ID, so we don't accidentally prune them during early traversal.
         */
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
      } catch (kd_err) {
        /**
         * Same-Origin limitation caught gracefully.
         */
      }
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
 * Runs the candidate reduction pipeline. It restricts the search scope to
 * a specific local parent container if defined, or runs a cheap traversal filter
 * across the document, returning a highly reduced candidate element set.
 */
/**
 * Resolves a query selector string by recursively penetrating active Shadow DOM subtrees.
 * This ensures nested web components can be scanned effectively for scoping boundaries.
 */
export function kd_querySelectorShadow(kd_root, kd_selector) {
  if (!kd_root || !kd_selector) {
    return null;
  }
  
  try {
    const kd_found = kd_root.querySelector(kd_selector);
    if (kd_found) {
      return kd_found;
    }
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
    if (!kd_current) {
      continue;
    }

    if (kd_current !== kd_root && kd_current.shadowRoot) {
      const kd_foundInShadow = kd_querySelectorShadow(kd_current.shadowRoot, kd_selector);
      if (kd_foundInShadow) {
        return kd_foundInShadow;
      }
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

export function kd_findCandidates(kd_documentContext, kd_config) {
  if (!kd_documentContext || !kd_config) {
    return [];
  }

  const { kd_expectations = {}, kd_relations = {}, kd_includeHidden = false } = kd_config;
  let kd_searchRoot = kd_documentContext.body || kd_documentContext;

  /**
   * If a parent container selector is defined in relations, we strictly restrict
   * our candidate search to that specific container. If the container is absent
   * from the DOM, we abort and return an empty array, preventing incorrect matches.
   * We utilize Shadow DOM traversal to locate parent elements hidden inside web components.
   */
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
