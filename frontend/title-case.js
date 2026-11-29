(() => {
  const acronyms = new Map([
    ['bir', 'BIR'], ['dole', 'DOLE'], ['gsis', 'GSIS'], ['hdmf', 'HDMF'],
    ['id', 'ID'], ['ids', 'IDs'], ['nbi', 'NBI'], ['ncr', 'NCR'],
    ['pag-ibig', 'Pag-IBIG'], ['pdf', 'PDF'], ['philhealth', 'PhilHealth'],
    ['php', 'PHP'], ['pin', 'PIN'], ['pins', 'PINs'], ['sop', 'SOP'],
    ['sops', 'SOPs'], ['sss', 'SSS'], ['tin', 'TIN'], ['ios', 'iOS'],
    ['iphone', 'iPhone'], ['wi-fi', 'Wi-Fi']
  ]);
  const contractions = new Set(['d', 'll', 'm', 're', 's', 't', 've']);
  const skipSelector = 'script, style, textarea, code, pre, [contenteditable]:not([contenteditable="false"])';
  const attributeSelector = '[placeholder], [title], [aria-label], [alt], input[type="button"], input[type="submit"], input[type="reset"]';

  function titleCaseText(value) {
    return String(value).replace(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*(?:-[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*)*/gu, word => {
      const acronym = acronyms.get(word.toLowerCase());
      if (acronym) return acronym;
      return word.split('-').map(part => part.split(/(['’])/).map((piece, index, pieces) => {
        if (piece === "'" || piece === '’') return piece;
        if (index > 1 && contractions.has(piece.toLowerCase()) && /['’]/.test(pieces[index - 1])) {
          return piece.toLowerCase();
        }
        if (/^\p{Lu}{2,}$/u.test(piece)) return piece;
        const [first, ...rest] = Array.from(piece);
        return first.toUpperCase() + rest.join('').toLowerCase();
      }).join('')).join('-');
    }).replace(/\be\.g\./gi, 'e.g.');
  }

  function observe(root, preserveSelector = '') {
    const shouldSkip = node => {
      const parent = node.parentElement;
      return parent?.closest(skipSelector) || (preserveSelector && parent?.closest(preserveSelector));
    };

    function update(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        if (!shouldSkip(node)) node.nodeValue = titleCaseText(node.nodeValue);
        return;
      }

      if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
        const elements = [];
        if (node.nodeType === Node.ELEMENT_NODE && node.matches(attributeSelector)) elements.push(node);
        if (node.querySelectorAll) elements.push(...node.querySelectorAll(attributeSelector));
        elements.forEach(element => {
          ['placeholder', 'title', 'aria-label', 'alt'].forEach(attribute => {
            if (element.hasAttribute(attribute)) {
              element.setAttribute(attribute, titleCaseText(element.getAttribute(attribute)));
            }
          });
          if (element.matches('input[type="button"], input[type="submit"], input[type="reset"]')) {
            element.value = titleCaseText(element.value);
          }
        });
      }

      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let textNode;
      while ((textNode = walker.nextNode())) {
        if (shouldSkip(textNode)) continue;
        const titleCased = titleCaseText(textNode.nodeValue);
        if (titleCased !== textNode.nodeValue) textNode.nodeValue = titleCased;
      }
    }

    update(root);
    const observer = new MutationObserver(records => records.forEach(record => {
      record.addedNodes.forEach(update);
    }));
    observer.observe(root, { childList: true, subtree: true });
    return observer;
  }

  window.SCTextCase = { observe };
})();
