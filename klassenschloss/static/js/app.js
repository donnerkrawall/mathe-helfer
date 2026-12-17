(() => {
  'use strict';

  const csrfMeta = document.querySelector('meta[name="csrf-token"]');
  const csrfToken = csrfMeta ? csrfMeta.getAttribute('content') : '';

  // -------------------------------------------------------------------------
  // Löschen nur nach Rückfrage
  // -------------------------------------------------------------------------
  document.querySelectorAll('form[data-confirm]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      const message = form.dataset.confirm || 'Wirklich löschen?';
      if (!window.confirm(message)) {
        event.preventDefault();
      }
    });
  });

  // -------------------------------------------------------------------------
  // Arbeitsblatt-Formular: Zeilen hinzufügen und entfernen
  // -------------------------------------------------------------------------
  const rowsContainer = document.getElementById('task-rows');
  const addRowButton = document.getElementById('add-row');
  const rowTemplate = document.getElementById('task-row-template');

  if (rowsContainer && addRowButton && rowTemplate) {
    const maxRows = Number.parseInt(rowsContainer.dataset.maxRows || '80', 10) || 80;

    const renumberRows = () => {
      rowsContainer.querySelectorAll('.task-row').forEach((row, index) => {
        const number = index + 1;
        const labelInput = row.querySelector('[data-label-input]');
        const solutionInput = row.querySelector('[data-solution-input]');

        if (labelInput) {
          labelInput.id = `task-label-${number}`;
          const label = row.querySelector('.task-row__label label');
          if (label) label.htmlFor = labelInput.id;
        }
        if (solutionInput) {
          solutionInput.id = `task-solution-${number}`;
          const solutionLabel = row.querySelector('.task-row__solution label');
          if (solutionLabel) solutionLabel.htmlFor = solutionInput.id;
        }
      });
    };

    addRowButton.addEventListener('click', () => {
      const currentRows = rowsContainer.querySelectorAll('.task-row').length;
      if (currentRows >= maxRows) {
        window.alert(`Ein Arbeitsblatt kann höchstens ${maxRows} Aufgaben haben.`);
        return;
      }
      const fragment = rowTemplate.content.cloneNode(true);
      rowsContainer.appendChild(fragment);
      renumberRows();
      const allRows = rowsContainer.querySelectorAll('.task-row');
      const newRow = allRows[allRows.length - 1];
      const firstInput = newRow ? newRow.querySelector('[data-label-input]') : null;
      if (firstInput) firstInput.focus();
    });

    rowsContainer.addEventListener('click', (event) => {
      const removeButton = event.target.closest('[data-remove-row]');
      if (!removeButton) return;
      const row = removeButton.closest('.task-row');
      if (!row) return;

      const allRows = rowsContainer.querySelectorAll('.task-row');
      if (allRows.length <= 1) {
        row.querySelectorAll('input').forEach((input) => {
          input.value = '';
        });
        row.classList.remove('task-row--error');
        const error = row.querySelector('.field-error');
        if (error) error.remove();
      } else {
        row.remove();
      }
      renumberRows();
    });

    renumberRows();
  }

  // -------------------------------------------------------------------------
  // Pause: Countdown anzeigen und Eingabe danach wieder freigeben
  // -------------------------------------------------------------------------
  const lockPanel = document.querySelector('[data-pause-seconds]');
  if (lockPanel) {
    const codeInput = lockPanel.querySelector('[data-code-input]');
    const unlockButton = lockPanel.querySelector('[data-unlock-button]');
    const pauseNote = lockPanel.querySelector('[data-pause-note]');
    const countdown = lockPanel.querySelector('[data-pause-countdown]');
    let remaining = Number.parseInt(lockPanel.dataset.pauseSeconds || '0', 10);

    const enableLockInputs = () => {
      if (codeInput) codeInput.disabled = false;
      if (unlockButton) unlockButton.disabled = false;
      if (pauseNote) pauseNote.hidden = true;
    };

    if (remaining > 0) {
      const timer = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          window.clearInterval(timer);
          if (countdown) countdown.textContent = '0';
          enableLockInputs();
          if (codeInput) codeInput.focus();
          return;
        }
        if (countdown) countdown.textContent = String(remaining);
      }, 1000);
    } else {
      enableLockInputs();
    }

    // Enter im Code-Feld soll das Schloss öffnen, nicht die Ergebnisse speichern.
    if (codeInput) {
      codeInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && unlockButton && !unlockButton.disabled) {
          event.preventDefault();
          unlockButton.click();
        }
      });
    }
  }

  // -------------------------------------------------------------------------
  // KI-Tipps
  // -------------------------------------------------------------------------
  const worksheetForm = document.getElementById('worksheet-form');
  const tipEndpoint =
    worksheetForm && worksheetForm.dataset.tipEndpoint
      ? worksheetForm.dataset.tipEndpoint
      : '';

  document.querySelectorAll('[data-tip-button]').forEach((button) => {
    const taskId = button.dataset.taskId;
    const panel = document.getElementById(`tip-panel-${taskId}`);
    if (!panel) return;

    const closeButton = panel.querySelector('[data-tip-close]');
    const submitButton = panel.querySelector('[data-tip-submit]');
    const textArea = panel.querySelector('[data-tip-text]');
    const fileInput = panel.querySelector('[data-tip-image]');
    const feedback = panel.querySelector('[data-tip-feedback]');
    const result = panel.querySelector('[data-tip-result]');
    const usage = document.querySelector(`[data-tip-usage="${taskId}"]`);
    let tipsUsed = Number.parseInt(button.dataset.tipsUsed || '0', 10) || 0;

    const setOpen = (open) => {
      panel.hidden = !open;
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open && submitButton) {
        const firstField = textArea || fileInput;
        if (firstField) window.setTimeout(() => firstField.focus(), 0);
      }
    };

    const updateUsage = () => {
      if (usage) {
        usage.textContent = tipsUsed > 0 ? `Tipps: ${tipsUsed} von 3` : '';
      }
      if (tipsUsed >= 3) {
        button.disabled = true;
        button.textContent = 'Alle 3 Tipps genutzt';
      } else {
        button.textContent = 'Tipp';
      }
    };

    button.addEventListener('click', () => {
      setOpen(panel.hidden);
    });

    if (closeButton) {
      closeButton.addEventListener('click', () => {
        setOpen(false);
        button.focus();
      });
    }

    if (!submitButton) {
      // Ohne API-Schlüssel öffnet der Knopf nur den freundlichen Hinweis.
      return;
    }

    submitButton.addEventListener('click', async () => {
      if (feedback) {
        feedback.hidden = true;
        feedback.textContent = '';
        feedback.classList.remove('is-error', 'is-success');
      }

      const showFeedback = (message, kind) => {
        if (!feedback) return;
        feedback.textContent = message;
        feedback.classList.remove('is-error', 'is-success');
        if (kind === 'error') feedback.classList.add('is-error');
        if (kind === 'success') feedback.classList.add('is-success');
        feedback.hidden = false;
      };

      const text = textArea ? textArea.value.trim() : '';
      const file = fileInput && fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;

      if (!text && !file) {
        showFeedback('Tippe die Aufgabe ab oder wähle ein Foto aus.', 'error');
        return;
      }

      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
      if (file) {
        if (!allowedTypes.includes(file.type)) {
          showFeedback('Bitte wähle ein Foto im Format JPG, PNG oder WEBP.', 'error');
          return;
        }
        if (file.size > 5 * 1024 * 1024) {
          showFeedback('Das Foto ist zu groß. Es darf höchstens 5 MB groß sein.', 'error');
          return;
        }
      }

      if (!tipEndpoint) {
        showFeedback('Der Tipp konnte nicht geholt werden. Bitte lade die Seite neu.', 'error');
        return;
      }

      const formData = new FormData();
      formData.append('task_id', taskId);
      formData.append('text', text);
      if (file) formData.append('image', file);

      const originalLabel = submitButton.textContent;
      submitButton.disabled = true;
      submitButton.textContent = 'Tipp wird geholt ...';

      try {
        const response = await fetch(tipEndpoint, {
          method: 'POST',
          headers: { 'X-CSRF-Token': csrfToken },
          body: formData,
          credentials: 'same-origin',
        });

        let data = null;
        try {
          data = await response.json();
        } catch (parseError) {
          data = null;
        }

        if (!response.ok || !data || !data.ok) {
          const message =
            data && data.error
              ? data.error
              : 'Der Tipp konnte nicht geholt werden. Bitte versuche es noch einmal.';
          showFeedback(message, 'error');
          return;
        }

        tipsUsed = Number.parseInt(String(data.tip_number), 10) || tipsUsed + 1;
        button.dataset.tipsUsed = String(tipsUsed);
        updateUsage();

        if (result) {
          result.replaceChildren();
          const heading = document.createElement('p');
          heading.className = 'tip-result-title';
          heading.textContent = `Tipp ${data.tip_number} von 3`;
          const tipParagraph = document.createElement('p');
          tipParagraph.textContent = data.tip;
          result.append(heading, tipParagraph);
          result.hidden = false;
        }

        const remaining = Number.parseInt(String(data.remaining), 10) || 0;
        const info =
          remaining > 0
            ? `Noch ${remaining} ${remaining === 1 ? 'Tipp' : 'Tipps'} für diese Aufgabe übrig.`
            : 'Das war der letzte Tipp für diese Aufgabe. Versuche es jetzt selbst weiter.';
        showFeedback(info, 'success');

        if (textArea) textArea.value = '';
        if (fileInput) fileInput.value = '';
        if (textArea) textArea.focus();
      } catch (error) {
        showFeedback(
          'Der Tipp konnte nicht geholt werden. Prüfe deine Internetverbindung und versuche es noch einmal.',
          'error'
        );
      } finally {
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      }
    });
  });
})();
