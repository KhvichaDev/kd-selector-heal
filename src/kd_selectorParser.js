/**
 * This module is responsible for parsing traditional CSS selector strings into
 * structured semantic expectations. Since web applications frequently change
 * class names during redizigns or builds, we break down these selectors to
 * capture their underlying intent, such as expected tags, semantic keywords,
 * and key state indicators. This tokenized structure forms the foundation of
 * our heuristic scoring engine when a rigid query selector fails.
 */

/**
 * Extracts clean keyword tokens from class names, IDs, or selector parts.
 * It splits camelCase, kebab-case, and snake_case strings, filters out
 * noise, and retains meaningful semantic words.
 */
export function kd_extractKeywords(kd_inputString) {
  if (!kd_inputString) {
    return [];
  }
  
  /**
   * We split the input string by non-alphabetical characters and boundary
   * transitions between lowercase and uppercase letters to capture separate
   * words from camelCase, kebab-case, or snake_case identifiers.
   */
  const kd_rawTokens = kd_inputString
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .map(kd_token => kd_token.toLowerCase().trim())
    .filter(kd_token => kd_token.length > 1);

  /**
   * We filter out generic framework noise and numbers that are highly
   * likely to represent dynamically generated hashes rather than
   * stable semantic meanings.
   */
  const kd_noiseWords = new Set([
    "btn", "button", "div", "span", "class", "wrapper", "container",
    "input", "field", "mat", "ng", "react", "vue", "js", "css"
  ]);

  return Array.from(new Set(kd_rawTokens)).filter(
    kd_token => !kd_noiseWords.has(kd_token) && isNaN(Number(kd_token))
  );
}

/**
 * Parses a CSS selector string into a structured configuration of expectations.
 * It extracts tag names, classes, IDs, attribute pairs, and pseudo-class rules.
 */
export function kd_parseSelector(kd_selectorString) {
  if (!kd_selectorString || typeof kd_selectorString !== "string") {
    return null;
  }

  /**
   * We normalize the selector string by collapsing whitespace to ensure
   * consistent tokenization across compound selector definitions.
   */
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

  if (kd_segments.length === 0) {
    return null;
  }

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

  /**
   * Extract parent container selector by isolating the prefix portion of the normalized CSS path.
   * This isolates the scoping elements that contain the target element, allowing the locator
   * to strictly restrict candidate searches to the matching parent tree if available in the DOM.
   */
  const kd_lastIndex = kd_normalized.lastIndexOf(kd_targetSegment);
  let kd_parentContainerSelector = "";
  if (kd_lastIndex > 0) {
    kd_parentContainerSelector = kd_normalized.substring(0, kd_lastIndex).trim();
    kd_parentContainerSelector = kd_parentContainerSelector.replace(/[\s+~>]+$/, "").trim();
  }

  /**
   * Compile a combined set of semantic keywords extracted from the classes and IDs
   * to assist the fuzzy matching engine when direct selectors fail.
   */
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
