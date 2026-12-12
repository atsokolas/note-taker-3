(function () {
  console.log('[DEBUG] content.js script has been injected.');

  if (window.hasRunNoteTakerScript) {
    console.log('[DEBUG] content.js already run, returning.');
    return;
  }
  window.hasRunNoteTakerScript = true;

  const BASE_URL = "https://note-taker-3-unrg.onrender.com";
  const NATIVE_APP_ID = "com.atsokolas.noeis.extension";
  
  let savedArticleId = null;
  let isHighlightingActive = false;

  async function sendNativeAuthMessage(message) {
    if (typeof browser !== "undefined" && browser.runtime?.sendNativeMessage) {
      try {
        return await browser.runtime.sendNativeMessage(NATIVE_APP_ID, message);
      } catch (_error) {
        return null;
      }
    }

    if (chrome.runtime?.sendNativeMessage) {
      return await new Promise((resolve) => {
        try {
          chrome.runtime.sendNativeMessage(NATIVE_APP_ID, message, (response) => {
            if (chrome.runtime?.lastError) {
              resolve(null);
              return;
            }
            resolve(response || null);
          });
        } catch (_error) {
          resolve(null);
        }
      });
    }

    return null;
  }

  async function getAuthToken() {
    const { token } = await chrome.storage.local.get("token");
    if (token) return token;

    const nativeResponse = await sendNativeAuthMessage({ command: "getAuthToken" });
    const nativeToken = nativeResponse?.token || "";
    if (nativeToken) {
      await chrome.storage.local.set({ token: nativeToken });
      return nativeToken;
    }
    return "";
  }

  // Tries to find the publication date in common HTML tags
  function findPublicationDate() {
    // 1. Try a standard <meta> tag
    const metaTag = document.querySelector('meta[property="article:published_time"]');
    if (metaTag) {
      return metaTag.getAttribute('content');
    }

    // 2. Try another common <meta> tag
    const metaTag2 = document.querySelector('meta[name="date"]');
    if (metaTag2) {
      return metaTag2.getAttribute('content');
    }

    // 3. Try the <time> element's datetime attribute
    const timeTag = document.querySelector('time[datetime]');
    if (timeTag) {
      return timeTag.getAttribute('datetime');
    }
    
    return ''; // Return empty if not found
  }
  const checkForExistingArticle = async () => {
    try {
        const token = await getAuthToken();
        if (!token) {
            console.log("[DEBUG] No token found, highlighting will remain inactive.");
            return;
        }

        const encodedUrl = encodeURIComponent(window.location.href);
        const response = await fetch(`${BASE_URL}/api/articles/by-url?url=${encodedUrl}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        if (!response.ok) return;
        const article = await response.json();

        if (article) {
            console.log("[DEBUG] Existing article found on page load:", article);
            savedArticleId = article._id;
            isHighlightingActive = true;
        } else {
            console.log("[DEBUG] No existing article found for this URL.");
        }
    } catch (error) {
        console.error("Error checking for existing article:", error);
    }
  };

  document.addEventListener("mouseup", (event) => {
    // Editing a note can clear the page selection before the Save click fires.
    if (!isHighlightingActive || event.target.closest('#nt-tooltip-wrapper')) return;
    document.getElementById('nt-tooltip-wrapper')?.remove();

    const selection = window.getSelection();
    const text = selection.toString().trim();
    if (text) addTooltipToSelection(text, selection.getRangeAt(0).cloneRange());
  });

  function addTooltipToSelection(text, range) {
    const tooltip = document.createElement("div");
    tooltip.id = 'nt-tooltip-wrapper';
    tooltip.innerHTML = `
      <textarea id="nt-note-input" aria-label="Note" placeholder="Add a note (optional)"></textarea>
      <input id="nt-tags-input" aria-label="Tags" placeholder="Tags (comma-separated, optional)">
      <button id="nt-save-highlight-button" type="button">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path>
        </svg>
        Save Highlight
      </button>
      <span role="status"></span>
    `;
    document.body.appendChild(tooltip);

    const place = () => {
      const rect = range.getBoundingClientRect();
      const gap = 10;
      const fit = (origin, size, limit) => Math.max(gap, Math.min(origin, limit - size - gap));
      const width = tooltip.offsetWidth;
      const height = tooltip.offsetHeight;
      const above = rect.top - height - gap;
      const left = rect.left + (rect.width - width) / 2;
      tooltip.style.left = `${fit(left, width, innerWidth)}px`;
      tooltip.style.top = `${fit(above >= gap ? above : rect.bottom + gap, height, innerHeight)}px`;
    };
    place();

    const save = tooltip.querySelector('button');
    save.addEventListener("click", async () => {
      const note = tooltip.querySelector('textarea').value;
      const tags = tooltip.querySelector('input').value.split(',').map(tag => tag.trim()).filter(Boolean);
      save.disabled = true;
      try {
        await saveHighlight(text, note, tags);
      } catch (error) {
        tooltip.querySelector('[role="status"]').textContent = error.message;
        save.disabled = false;
        place();
        return;
      }

      if (tooltip.isConnected) window.getSelection().removeAllRanges();
      tooltip.remove();
      const mark = document.createElement("mark");
      mark.className = 'noeis-highlight';
      try {
        range.surroundContents(mark);
      } catch (error) {
        console.error("Error applying visual highlight:", error);
      }
    });
  }

  async function saveHighlight(text, note, tags) {
    if (!savedArticleId) throw new Error("Save the article before highlighting.");
    const token = await getAuthToken();
    if (!token) throw new Error("Sign in to save this highlight.");

    const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
    const response = await fetch(`${BASE_URL}/articles/${savedArticleId}/highlights`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text, note, tags })
    });
    if (!response.ok) throw new Error("Could not save this highlight. Try again.");

    fetch(`${BASE_URL}/api/tour/events`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        eventType: "highlight_captured",
        metadata: { source: "extension_content" }
      })
    }).catch(error => console.warn("Failed to report highlight capture:", error));
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    
    // --- Block 1: Get Clean Article ---
    if (message.action === "getCleanArticle") {
      if (typeof Readability === "undefined") {
        sendResponse({ error: "Readability library not available." });
        return;
      }
      
      const documentClone = document.cloneNode(true);
      const reader = new Readability(documentClone);
      const article = reader.parse();
      
      if (!article || !article.content) {
          sendResponse({ error: "Could not parse article content." });
          return;
      }
      
      // Clean the byline by removing "By " if it exists
      const author = (article.byline || '').replace(/^By\s/i, '').trim();

      sendResponse({ 
        article: {
          title: article.title,
          content: article.content,
          author: author, // Use the new, clean author variable
          siteName: article.siteName || '',
          publicationDate: findPublicationDate()
        }
      });
      
      return; // Stop execution for this message
    } // <-- THIS CLOSING BRACE WAS MISSING
    
    // --- Block 2: Activate Highlighting ---
    else if (message.action === "activateHighlighting") {
      isHighlightingActive = true;
      console.log(`[DEBUG] Highlighting activated. isHighlightingActive is now: ${isHighlightingActive}`);
      sendResponse({ success: true });
    } 
    
    // --- Block 3: Article Saved ---
    else if (message.action === "articleSaved") {
      savedArticleId = message.article.id;
      console.log(`[DEBUG] 'articleSaved' message received. Stored ID is now: ${savedArticleId}`);
      sendResponse({ success: true }); // Acknowledge the message
    }
  });

  checkForExistingArticle();
})();
