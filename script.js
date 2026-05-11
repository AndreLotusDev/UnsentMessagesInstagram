(async () => {
  const bot = window.__igUnsendBot = {
    stop: false,
    removidas: 0,
    tentativas: 0,
    ciclos: 0,

    mensagensIgnoradas: new Set(),
    mensagensProcessadas: new Set(),

    config: {
      hoverMs: 750,
      menuMs: 600,
      modalMs: 750,
      afterActionMs: 1100,
      scrollMs: 900,
      scrollPx: 650,

      maxCiclos: 150,
      maxFalhasSeguidasNaTela: 10,
      maxRemocoesPorTela: 60,

      debug: true
    }
  };

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  const log = (...args) => {
    if (bot.config.debug) console.log("[IG-UNSEND]", ...args);
  };

  const norm = (txt) =>
    (txt || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();

  const isVisible = (el) => {
    if (!el || !(el instanceof Element)) return false;

    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);

    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== "hidden" &&
      style.display !== "none" &&
      rect.bottom >= 0 &&
      rect.top <= window.innerHeight &&
      rect.right >= 0 &&
      rect.left <= window.innerWidth
    );
  };

  const isBelowViewport = (el) => {
    const rect = el.getBoundingClientRect();
    return rect.top > window.innerHeight || rect.bottom > window.innerHeight;
  };

  const rgbFromCss = (value) => {
    const match = String(value).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);

    if (!match) return null;

    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3])
    };
  };

  const isBlueColor = (color) => {
    if (!color) return false;

    return (
      color.b > 130 &&
      color.g > 60 &&
      color.r < 160 &&
      color.b > color.r + 35
    );
  };

  const hasBlueBackground = (el) => {
    let node = el;

    for (let i = 0; i < 10 && node && node instanceof Element; i++) {
      const style = window.getComputedStyle(node);
      const bg = rgbFromCss(style.backgroundColor);

      if (isBlueColor(bg)) {
        return true;
      }

      node = node.parentElement;
    }

    return false;
  };

  const findBlueBubble = (el) => {
    let node = el;

    for (let i = 0; i < 10 && node && node instanceof Element; i++) {
      const style = window.getComputedStyle(node);
      const bg = rgbFromCss(style.backgroundColor);

      if (isBlueColor(bg)) {
        return node;
      }

      node = node.parentElement;
    }

    return null;
  };

  const getChatScroller = () => {
    const candidates = [...document.querySelectorAll("div")]
      .filter(el => {
        const style = window.getComputedStyle(el);
        const rect = el.getBoundingClientRect();

        return (
          isVisible(el) &&
          el.scrollHeight > el.clientHeight + 200 &&
          /(auto|scroll)/i.test(style.overflowY) &&
          rect.height > 250 &&
          rect.width > 300
        );
      })
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();

        const scoreA =
          ra.height +
          (ra.left > window.innerWidth * 0.25 ? 1000 : 0) +
          (ra.width > window.innerWidth * 0.35 ? 500 : 0);

        const scoreB =
          rb.height +
          (rb.left > window.innerWidth * 0.25 ? 1000 : 0) +
          (rb.width > window.innerWidth * 0.35 ? 500 : 0);

        return scoreB - scoreA;
      });

    return candidates[0] || document.scrollingElement || document.documentElement;
  };

  const looksLikeMyMessage = (messageEl, container) => {
    const msgRect = messageEl.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();

    const msgCenterX = msgRect.left + msgRect.width / 2;
    const containerCenterX = containerRect.left + containerRect.width / 2;

    const rightAligned =
      msgRect.right > containerRect.right - 180 &&
      msgRect.left > containerRect.left + 120;

    return msgCenterX > containerCenterX || rightAligned;
  };

  const isMediaCard = (el) => {
    if (!el || !(el instanceof Element)) return false;

    const rect = el.getBoundingClientRect();

    if (rect.width < 120 || rect.height < 80) return false;
    if (rect.width > 520 || rect.height > 700) return false;

    const hasMedia =
      !!el.querySelector("img, video, canvas") ||
      !!el.querySelector('svg[aria-label="Collage"]') ||
      !!el.querySelector('svg[aria-label="Reel"]') ||
      !!el.querySelector('svg[aria-label="Vídeo"]') ||
      !!el.querySelector('svg[aria-label="Video"]');

    const hasClickable =
      el.getAttribute("role") === "button" ||
      !!el.querySelector('[role="button"], a[href]');

    if (!hasMedia || !hasClickable) return false;

    const text = norm(el.innerText || el.textContent);

    const ignored =
      text === "instagram" ||
      text === "mensagem" ||
      text === "enviar mensagem" ||
      text === "pesquisar";

    if (ignored) return false;

    return true;
  };

  const findMediaCard = (el, container) => {
    let node = el;

    for (let i = 0; i < 10 && node && node instanceof Element; i++) {
      if (
        isVisible(node) &&
        !isBelowViewport(node) &&
        isMediaCard(node) &&
        looksLikeMyMessage(node, container)
      ) {
        return node;
      }

      node = node.parentElement;
    }

    return null;
  };

  const getMessageKey = (el) => {
    const rect = el.getBoundingClientRect();
    const text = norm(el.innerText || el.textContent);
    const mediaSrc =
      el.querySelector("img, video")?.getAttribute("src") ||
      el.querySelector("a[href]")?.getAttribute("href") ||
      "";

    return [
      text.slice(0, 140),
      mediaSrc.slice(0, 120),
      Math.round(rect.width),
      Math.round(rect.height),
      Math.round(rect.left / 10) * 10
    ].join("|");
  };

  const getClickable = (el) => {
    if (!el) return null;

    return el.closest(
      'button, [role="button"], [role="menuitem"], a, div[tabindex="0"]'
    ) || el;
  };

  const clickReal = async (el) => {
    if (!el) return false;
    if (!isVisible(el)) return false;
    if (isBelowViewport(el)) return false;

    el.focus?.();

    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;

    const options = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y
    };

    if (window.PointerEvent) {
      el.dispatchEvent(new PointerEvent("pointerover", options));
      el.dispatchEvent(new PointerEvent("pointerenter", options));
      el.dispatchEvent(new PointerEvent("pointerdown", options));
      el.dispatchEvent(new PointerEvent("pointerup", options));
    }

    el.dispatchEvent(new MouseEvent("mouseover", options));
    el.dispatchEvent(new MouseEvent("mousedown", options));
    el.dispatchEvent(new MouseEvent("mouseup", options));
    el.dispatchEvent(new MouseEvent("click", options));

    el.click?.();

    await sleep(150);

    return true;
  };

  const hoverReal = async (el) => {
    if (!el) return false;
    if (!isVisible(el)) return false;
    if (isBelowViewport(el)) return false;

    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;

    const options = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y
    };

    if (window.PointerEvent) {
      el.dispatchEvent(new PointerEvent("pointerover", options));
      el.dispatchEvent(new PointerEvent("pointerenter", options));
      el.dispatchEvent(new PointerEvent("pointermove", options));
    }

    el.dispatchEvent(new MouseEvent("mouseover", options));
    el.dispatchEvent(new MouseEvent("mouseenter", options));
    el.dispatchEvent(new MouseEvent("mousemove", options));

    await sleep(bot.config.hoverMs);

    return true;
  };

  const pressEsc = () => {
    document.dispatchEvent(new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true
    }));
  };

  const findByText = (regex, root = document) => {
    const nodes = [
      ...root.querySelectorAll(
        'button, [role="button"], [role="menuitem"], div, span'
      )
    ];

    for (const node of nodes) {
      if (!isVisible(node)) continue;

      const text = norm(
        node.innerText ||
        node.textContent ||
        node.getAttribute("aria-label")
      );

      if (regex.test(text)) {
        return getClickable(node);
      }
    }

    return null;
  };

  const findMoreButtonNear = (target) => {
    const targetRect = target.getBoundingClientRect();

    const possible = [
      ...document.querySelectorAll(
        'button, [role="button"], svg[aria-label], div[aria-label], span[aria-label]'
      )
    ];

    const buttons = possible
      .map(el => {
        const label = norm(
          el.getAttribute("aria-label") ||
          el.innerText ||
          el.textContent
        );

        if (!/(^mais$|mais opções|mais ações|more|options|opções)/i.test(label)) {
          return null;
        }

        const clickable = getClickable(el);

        if (!clickable || !isVisible(clickable)) return null;
        if (isBelowViewport(clickable)) return null;

        const rect = clickable.getBoundingClientRect();

        const nearVertically =
          rect.top >= targetRect.top - 130 &&
          rect.bottom <= targetRect.bottom + 130;

        const nearHorizontally =
          rect.left >= targetRect.left - 360 &&
          rect.right <= targetRect.right + 360;

        if (!nearVertically || !nearHorizontally) return null;

        return clickable;
      })
      .filter(Boolean);

    return buttons[0] || null;
  };

  const findModalAnularEnvioButton = () => {
    const visibleButtons = [...document.querySelectorAll("button")]
      .filter(button => isVisible(button))
      .filter(button => norm(button.innerText || button.textContent) === "anular envio");

    if (!visibleButtons.length) return null;

    const modalButton = visibleButtons.find(button => {
      let node = button;

      for (let i = 0; i < 8 && node && node instanceof Element; i++) {
        const text = norm(node.innerText || node.textContent);

        if (
          text.includes("anular envio da mensagem") ||
          text.includes("esta ação vai remover a mensagem") ||
          text.includes("as mensagens anuladas")
        ) {
          return true;
        }

        node = node.parentElement;
      }

      return false;
    });

    return modalButton || visibleButtons[visibleButtons.length - 1];
  };

  const clickModalAnularEnvio = async () => {
    await sleep(bot.config.modalMs);

    const button = findModalAnularEnvioButton();

    if (!button) {
      console.log(
        "[IG-UNSEND] Botões visíveis encontrados:",
        [...document.querySelectorAll("button")]
          .filter(isVisible)
          .map(b => norm(b.innerText || b.textContent))
      );

      return false;
    }

    log("Confirmando no botão final da modal: Anular envio");

    button.focus?.();

    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;

    const options = {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: window,
      clientX: x,
      clientY: y
    };

    if (window.PointerEvent) {
      button.dispatchEvent(new PointerEvent("pointerover", options));
      button.dispatchEvent(new PointerEvent("pointerenter", options));
      button.dispatchEvent(new PointerEvent("pointerdown", options));
      button.dispatchEvent(new PointerEvent("pointerup", options));
    }

    button.dispatchEvent(new MouseEvent("mouseover", options));
    button.dispatchEvent(new MouseEvent("mousedown", options));
    button.dispatchEvent(new MouseEvent("mouseup", options));
    button.dispatchEvent(new MouseEvent("click", options));

    button.click?.();

    await sleep(500);

    return true;
  };

  const isAllowedOwnMessageTarget = (target, container) => {
    if (!target) return false;
    if (!isVisible(target)) return false;
    if (isBelowViewport(target)) return false;
    if (!looksLikeMyMessage(target, container)) return false;

    return hasBlueBackground(target) || isMediaCard(target);
  };

  const getMessageTargets = (container) => {
    const containerRect = container.getBoundingClientRect();

    const rawNodes = [
      ...container.querySelectorAll('[dir="auto"], div, span, img, video, [role="button"], a[href]')
    ];

    const nodes = rawNodes
      .filter(el => {
        if (!isVisible(el)) return false;
        if (isBelowViewport(el)) return false;

        const rect = el.getBoundingClientRect();

        const insideContainer =
          rect.top >= containerRect.top - 20 &&
          rect.bottom <= containerRect.bottom + 20;

        if (!insideContainer) return false;

        return rect.height >= 14 && rect.width >= 20;
      })
      .sort((a, b) => {
        return b.getBoundingClientRect().top - a.getBoundingClientRect().top;
      });

    const unique = [];
    const seen = new Set();

    for (const node of nodes) {
      const blueBubble = findBlueBubble(node);
      const mediaCard = findMediaCard(node, container);

      const target = blueBubble || mediaCard;

      if (!target) continue;

      const key = getMessageKey(target);

      if (seen.has(key)) continue;
      seen.add(key);

      if (bot.mensagensIgnoradas.has(key)) continue;
      if (bot.mensagensProcessadas.has(key)) continue;

      if (!isAllowedOwnMessageTarget(target, container)) {
        bot.mensagensIgnoradas.add(key);
        continue;
      }

      unique.push(target);
    }

    return unique;
  };

  const tryUnsendFromTarget = async (target, container) => {
    bot.tentativas++;

    const key = getMessageKey(target);

    if (bot.mensagensIgnoradas.has(key)) return false;
    if (bot.mensagensProcessadas.has(key)) return false;

    if (!isAllowedOwnMessageTarget(target, container)) {
      bot.mensagensIgnoradas.add(key);
      log("Ignorada: não parece ser mensagem sua azul ou mídia/post seu.");
      return false;
    }

    const hovered = await hoverReal(target);

    if (!hovered) {
      bot.mensagensIgnoradas.add(key);
      log("Ignorada: não foi possível aplicar hover.");
      return false;
    }

    const moreButton = findMoreButtonNear(target);

    if (!moreButton) {
      bot.mensagensIgnoradas.add(key);
      log("Ignorada: não encontrou botão de três pontos perto da mensagem.");
      return false;
    }

    log("Mensagem sua detectada. Abrindo opções...");

    await clickReal(moreButton);
    await sleep(bot.config.menuMs);

    const unsendOption = findByText(
      /^(anular envio|cancelar envio|anular o envio|cancelar o envio|unsend|unsend message)$/i
    );

    if (!unsendOption) {
      pressEsc();
      await sleep(250);

      bot.mensagensIgnoradas.add(key);
      log("Ignorada: menu abriu, mas não encontrou Anular envio.");
      return false;
    }

    log("Clicando no item do menu: Anular envio...");

    await clickReal(unsendOption);
    await sleep(400);

    const confirmed = await clickModalAnularEnvio();

    if (!confirmed) {
      log("Modal abriu, mas não conseguiu clicar no botão final Anular envio.");
      pressEsc();
      await sleep(300);
      return false;
    }

    bot.removidas++;
    bot.mensagensProcessadas.add(key);

    await sleep(bot.config.afterActionMs);

    return true;
  };

  const scrollOnlyUp = async (container) => {
    const before = container.scrollTop;

    container.scrollBy({
      top: -Math.abs(bot.config.scrollPx),
      behavior: "smooth"
    });

    await sleep(bot.config.scrollMs);

    const after = container.scrollTop;

    if (after > before) {
      container.scrollTop = before;
      return false;
    }

    return Math.abs(after - before) > 5;
  };

  const processarTelaAtualSemScroll = async (container) => {
    let removidasNaTela = 0;
    let falhasSeguidas = 0;

    while (!bot.stop) {
      const targets = getMessageTargets(container);

      log(`Mensagens suas removíveis visíveis nesta posição: ${targets.length}`);

      if (!targets.length) {
        break;
      }

      const target = targets[0];

      const removed = await tryUnsendFromTarget(target, container);

      if (removed) {
        removidasNaTela++;
        falhasSeguidas = 0;
      } else {
        falhasSeguidas++;
      }

      if (removidasNaTela >= bot.config.maxRemocoesPorTela) {
        log("Limite de remoções por tela atingido. Vai reavaliar antes de subir.");
        break;
      }

      if (falhasSeguidas >= bot.config.maxFalhasSeguidasNaTela) {
        log("Muitas falhas seguidas nesta tela. Vai considerar a tela processada.");
        break;
      }

      await sleep(250);
    }

    return removidasNaTela;
  };

  const container = getChatScroller();

  console.log(
    "%cIG Unsend Bot iniciado.",
    "color:#00c853;font-weight:bold"
  );
  console.log("Agora ele tenta remover mensagens azuis e também posts/mídias enviados por você.");
  console.log("Para parar, rode:");
  console.log("window.__igUnsendBot.stop = true");

  let ciclosSemRemover = 0;

  while (!bot.stop && bot.ciclos < bot.config.maxCiclos) {
    bot.ciclos++;

    log(`Iniciando ciclo ${bot.ciclos}. Primeiro vai limpar a tela atual sem rolar.`);

    const removidasNaTela = await processarTelaAtualSemScroll(container);

    if (removidasNaTela === 0) {
      ciclosSemRemover++;
    } else {
      ciclosSemRemover = 0;
    }

    const aindaTemMensagemNaTela = getMessageTargets(container).length > 0;

    if (aindaTemMensagemNaTela) {
      log("Ainda existem mensagens suas visíveis. Mantendo a posição, sem scroll.");
      continue;
    }

    log("Tela atual sem mensagens suas removíveis. Subindo o chat agora.");

    const movedUp = await scrollOnlyUp(container);

    console.log(
      `Ciclo finalizado. Removidas nesta tela: ${removidasNaTela}. Total: ${bot.removidas}. Ignoradas: ${bot.mensagensIgnoradas.size}.`
    );

    if (!movedUp && ciclosSemRemover >= 2) {
      console.log("Chegou no topo ou não encontrou mais mensagens removíveis.");
      break;
    }
  }

  console.log(
    `%cFinalizado. Total removido: ${bot.removidas}. Tentativas: ${bot.tentativas}. Ignoradas: ${bot.mensagensIgnoradas.size}.`,
    "color:#00c853;font-weight:bold"
  );
})();
