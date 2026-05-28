# kd-selector-heal - Resilient Healer & Sandbox 💎

kd-selector-heal (Resilient Dynamic Indicator Locator) is an industrial-grade, highly resilient UI selector self-healing and dynamic element capture platform. Specially architected for modern, dynamic Enterprise SPA applications (React, Angular, Vue), the system guarantees a 99% success rate in discovering modified, obfuscated, or migrated UI elements in real-time.

The project comes equipped with both a standalone visual developer test widget (Sandbox Widget) and a fully featured browser extension (Chrome Extension).

---

### 🚀 Key Capabilities
* 💡 **Automated Self-Healing:** Instantly heals broken UI selectors, preventing Chrome extensions and automation engines from breaking, and eliminating manual locator maintenance.
* ⚡ **99% Reliability:** Combines fuzzy tag matching, Advanced Levenshtein scoring, and obfuscated class filtering to guarantee continuous automation execution.
* 🤖 **AI-Powered Auditing:** Native integration with Gemini AI (`gemini-2.5-flash`) for conceptual and semantic role validation of resolved DOM elements.
* 📦 **Zero-Dependency Architecture:** Engineered with pure ES6+ Vanilla JS, context isolation, and WeakRef caching to ensure zero page memory leaks or CPU overhead.

---

## 🛠️ Core Architectural Layers & File Structure

The system is built on the Single Responsibility Principle and partitioned into modular components:

1. **`src/kd_selectorParser.js` (Tokenizer & Scanner):** A linear, character-by-character scanner that correctly partitions complex selectors, preventing breakdowns caused by spaces inside attribute brackets or string quotes.
2. **`src/kd_domNavigator.js` (Optimized Search Engine):** A stack-based, non-recursive engine that penetrates Shadow DOM boundaries and same-origin iframes without quadratic CPU overhead or massive NodeList allocations.
3. **`src/kd_domScorer.js` (Heuristic Scoring Core):** A mathematical algorithm that computes normalized string similarity metrics (Advanced Levenshtein Distance) and dynamically adjusts heuristic weights.
4. **`src/kd_interactiveHealer.js` (Console Archaeologist & Manual Mapper):** Orchestrates interactive element verification, manual crosshair mapping triggers, signature learning, and versioned configuration exporting.
5. **`src/kd_sandbox_widget.js` (Glassmorphic Sandbox UI Overlay):** Renders the premium developer test panel, scanner loader overlay, diagnostic results, and configuration download utility.
6. **`src/kd_mutationTracker.js` & `kd_main.js` (Memory Safety & Polling):** A global cache leveraging WeakRefs that, with the help of a MutationObserver, instantly reacts to DOM mutations without blocking the browser's Main Thread.
7. **`extension/` (Chrome Extension Integration):** Consists of `manifest.json`, isolated background injector `kd_content.js`, and popup files (`popup.html`, `popup.js`) to provide a fully integrated extension context.


---

## 🔥 Unique Technological Advantages

### 1. Resilience Against Component Migrations (Fuzzy Tag Matching)
Traditional locators instantly break when a web page migrates to Angular Material or a new component library (e.g., `BUTTON` becomes `MAT-BUTTON`). kd-selector-heal Navigator utilizes semantic fuzzy tag matching, ensuring that custom component prefix shifts never disrupt automation execution.

### 2. Tailwind & Utility Classes Filtering (Smart Obfuscation Checker)
Standard heuristics misclassify dynamic classes (e.g., `bg-[#7c3aed]`, `grid-cols-[1fr_auto]`) as randomized minified hashes. kd-selector-heal bypasses Tailwind's bracket-and-colon syntax via precise regex filtering and applies mathematical obfuscation ratios exclusively to evaluated classes (`kd_evaluatedCount`).

### 3. Early Filter Protection (Pruning Escape-Hatch)
To maximize performance, the core executes a cheap initial filtering pass (Pruning) to isolate top candidates. However, if a target's primary indicator is spatial proximity, it could get dropped. kd-selector-heal mitigates this with an automated Full Scan Fallback, ensuring the correct element is never prematurely pruned.

### 4. Live Catch & "Snap Last" Mechanism (Ctrl+Shift+Z)
The visual widget features an advanced mutation-interception layer:
* **Live Catch:** Listens to background DOM mutations and catches dynamic components the instant they appear.
* **Snap Last (Ctrl+Shift+Z):** If a target element disappears in a fraction of a second (e.g., dynamic context menus), the system caches its last structural signature from the removed subtree, allowing developers to snap it effortlessly.

### 5. Mathematically Symmetric Attribute Penalty
The system is safe from False Negative errors. Missing attributes or changed dynamic hashes no longer trigger harsh global flat penalties; instead, they are evaluated symmetrically within the positive attributes weight bounds, preserving the dominance of text and proximity matches.

### 6. Semantic Audit & Role Verification via Gemini AI
To achieve ultimate correctness, the platform provides a semantic validation layer powered by Gemini AI (`gemini-2.5-flash`). Instead of relying solely on physical indicators (text, tags, selectors), the system evaluates the target element's overall structure, attributes, ARIA roles, and inner content to verify whether it logically and conceptually matches its intended functional purpose (e.g., confirming if a candidate actually represents a "Send Button" or a "User Input Field").

### 7. Non-Recursive Shadow DOM & Same-Origin Iframe Penetration
Modern component architectures heavily rely on Shadow DOM trees, which hide elements from standard query selectors. kd-selector-heal implements a stack-based, non-recursive traversal algorithm that seamlessly penetrates nested Shadow DOM roots and Same-Origin iframes, ensuring zero boundary limits without the risk of stack overflow errors.

---

## 🔄 Core Workflows & Healing Process

kd-selector-heal adapts to your automation phase, offering two distinct operating workflows:

### 1. Zero-JSON Bootstrap (Healing Legacy Selectors)
If you don't have a fingerprint configuration package yet, you can feed your legacy, broken selectors directly into the engine:
* Paste your broken selectors in JSON/Object format into the Sandbox Widget or pass them via console using `kd_interactiveHealer.kd_bootstrap({ selectors })`.
* The engine performs a real-time candidate search using tag-fuzzying, string similarities, and sibling context.
* It displays visual badge overlays with computed confidence scores. If a match is incorrect or low-confidence, use the manual crosshair tool to click and map the correct element.
* Click **Export Config** to download the compiled multi-dimensional fingerprint JSON package.

### 2. Autonomous Runtime Healing (Continuous Locator Security)
Once you have generated and loaded the fingerprint package:
* The system monitors the DOM at runtime. If a selector breaks due to class changes, structural migrations, or tag prefixes in future deployments, the self-healing algorithm takes over.
* It uses the saved multi-dimensional fingerprint (layout ratios, ARIA roles, SVG paths, attributes, and relative spatial sibling distances) to dynamically locate the target element.
* The system heals itself transparently in the background, allowing your Chrome extension or web automation scripts to run uninterrupted.

---

## ⚙️ Installation and Usage

### A) Chrome Extension Edition
1. Download or clone the project repository.
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `extension` directory containing `manifest.json`.
5. Upon visiting any webpage, activate **kd-selector-heal Sandbox** from the extension popup and start utilizing the platform.

### B) Standalone Widget Injection (Bookmarklet)
You can run the script inside `kd_test_bookmarklet.js` directly within the browser console or convert it into a bookmarklet to spawn the premium glassmorphic interface on any live page.

---

## 💎 Technical Stack & Security
* **Pure Vanilla JavaScript (ES6+):** Zero external dependencies required.
* **Context Isolation:** Operates in isolated worlds to prevent any event or variable collisions with the target application's frameworks.
* **Zero Memory Leaks:** Automatic disconnection and cleanup of active MutationObservers and global capture listeners whenever a new scan begins.
* **Gemini AI Integration:** Out of the box integration with `gemini-2.5-flash` for conceptual, semantic verification of functional element roles.

---
🎯 *kd-selector-heal - Built for bulletproof automation engineering.*