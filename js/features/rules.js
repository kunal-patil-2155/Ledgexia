/**
 * Ledgexia Rules Feature Module
 * Provides rule management modal UI, rule creation/editing, dry-run previewing,
 * and bulk application across transactions.
 */

import { store } from '../core/state.js';
import { Modal } from '../components/modal.js';
import { Toast } from '../components/toast.js';
import { FormatUtil } from '../utils/formatting.js';
import { RulesEngine } from './rules/rules-engine.js';

export class RulesFeature {
  static openRulesManagerModal() {
    const state = store.getState();
    const rules = RulesEngine.sortRules(state.rules || []);

    let rowsHtml = '';
    rules.forEach(r => {
      const condSummary = (r.conditions || [])
        .map(c => `<code>${FormatUtil.escapeHTML(c.field)} ${FormatUtil.escapeHTML(c.operator)} "${FormatUtil.escapeHTML(String(c.value))}"</code>`)
        .join(' AND ');

      const actSummary = (r.actions || [])
        .map(a => `<code>${FormatUtil.escapeHTML(a.type)} -> "${FormatUtil.escapeHTML(String(a.value))}"</code>`)
        .join(', ');

      const statusBadge = r.enabled !== false
        ? `<span class="badge badge-success text-xs">Enabled</span>`
        : `<span class="badge badge-neutral text-xs">Disabled</span>`;

      rowsHtml += `
        <tr data-rule-id="${r.id}">
          <td class="font-bold py-2 px-3">${r.priority ?? 10}</td>
          <td class="py-2 px-3 font-medium">${FormatUtil.escapeHTML(r.name)}</td>
          <td class="py-2 px-3 text-xs">${condSummary || 'None'}</td>
          <td class="py-2 px-3 text-xs">${actSummary || 'None'}</td>
          <td class="py-2 px-3">${statusBadge}</td>
          <td class="py-2 px-3 text-xs text-muted text-center">${r.matchCount || 0}</td>
          <td class="py-2 px-3 text-right">
            <div class="flex justify-end gap-1">
              <button class="btn btn-ghost btn-xs" data-action="toggle-rule-state" data-id="${r.id}">${r.enabled !== false ? 'Disable' : 'Enable'}</button>
              <button class="btn btn-ghost btn-xs" data-action="edit-rule-def" data-id="${r.id}">Edit</button>
              <button class="btn btn-ghost btn-xs text-danger" data-action="delete-rule-def" data-id="${r.id}">&times;</button>
            </div>
          </td>
        </tr>
      `;
    });

    Modal.openCustom('Automation Rules Engine', `
      <div class="flex justify-between items-center mb-3">
        <span class="text-xs text-muted">Rules automatically categorize and normalize transactions during import and ledger creation.</span>
        <div class="flex gap-2">
          <button class="btn btn-ghost btn-sm" data-action="preview-rules-run">Preview Matches</button>
          <button class="btn btn-secondary btn-sm" data-action="apply-rules-now">Run Rules Now</button>
          <button class="btn btn-primary btn-sm" data-action="create-new-rule">+ Add Rule</button>
        </div>
      </div>
      <div class="table-container mb-4">
        <table class="data-table text-sm">
          <thead>
            <tr>
              <th style="width: 50px;">Prio</th>
              <th>Rule Name</th>
              <th>Conditions</th>
              <th>Actions</th>
              <th>Status</th>
              <th class="text-center">Matches</th>
              <th class="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="7" class="text-center text-muted py-6">No automation rules configured. Click "+ Add Rule" to create one.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="flex justify-end">
        <button class="btn btn-secondary btn-sm" data-modal-close>Close</button>
      </div>
    `);
  }

  static openCreateRuleModal(prefill = {}) {
    Modal.openCustom('Create Automation Rule', `
      <form id="create-rule-form">
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Rule Name</label>
            <input type="text" id="rul-name" class="form-control" placeholder="e.g. Starbucks Categorization" value="${FormatUtil.escapeHTML(prefill.name || '')}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Priority (Lower = Higher Priority)</label>
            <input type="number" id="rul-priority" class="form-control" value="${prefill.priority || 10}" required>
          </div>
        </div>

        <div class="card p-3 mb-3 bg-subtle">
          <h4 class="text-xs font-bold text-muted uppercase tracking-wider mb-2">IF Conditions (Match Transaction)</h4>
          <div class="grid-three-col gap-2 mb-2">
            <div class="form-group">
              <label class="form-label text-xs">Field</label>
              <select id="rul-cond-field" class="form-control form-select">
                <option value="description" selected>Payee / Description</option>
                <option value="amount">Amount</option>
                <option value="type">Transaction Type</option>
                <option value="category">Existing Category</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Operator</label>
              <select id="rul-cond-operator" class="form-control form-select">
                <option value="contains" selected>Contains</option>
                <option value="exact">Exact Match</option>
                <option value="starts_with">Starts With</option>
                <option value="ends_with">Ends With</option>
                <option value="regex">Regex (Safe)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Value</label>
              <input type="text" id="rul-cond-value" class="form-control" placeholder="e.g. Starbucks" value="${FormatUtil.escapeHTML(prefill.conditionValue || '')}" required>
            </div>
          </div>
        </div>

        <div class="card p-3 mb-3 bg-subtle">
          <h4 class="text-xs font-bold text-muted uppercase tracking-wider mb-2">THEN Actions (Apply Updates)</h4>
          <div class="grid-two-col gap-2">
            <div class="form-group">
              <label class="form-label text-xs">Assign Category</label>
              <select id="rul-act-category" class="form-control form-select">
                <option value="">Do Not Change</option>
                <option value="Dining & Social" ${prefill.category === 'Dining & Social' ? 'selected' : ''}>Dining & Social</option>
                <option value="Groceries" ${prefill.category === 'Groceries' ? 'selected' : ''}>Groceries</option>
                <option value="Housing & Rent" ${prefill.category === 'Housing & Rent' ? 'selected' : ''}>Housing & Rent</option>
                <option value="Utilities" ${prefill.category === 'Utilities' ? 'selected' : ''}>Utilities</option>
                <option value="Infrastructure" ${prefill.category === 'Infrastructure' ? 'selected' : ''}>Infrastructure</option>
                <option value="Software & Hardware" ${prefill.category === 'Software & Hardware' ? 'selected' : ''}>Software & Hardware</option>
                <option value="Transportation" ${prefill.category === 'Transportation' ? 'selected' : ''}>Transportation</option>
                <option value="General" ${prefill.category === 'General' ? 'selected' : ''}>General</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Normalize Payee Description (Optional)</label>
              <input type="text" id="rul-act-normalize" class="form-control" placeholder="e.g. Starbucks" value="${FormatUtil.escapeHTML(prefill.normalizePayee || '')}">
            </div>
          </div>
        </div>

        <div id="rul-create-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="rul-create-submit-btn" class="btn btn-primary btn-sm">Save Rule</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#create-rule-form');
      const errEl = modalEl.querySelector('#rul-create-error');
      const submitBtn = modalEl.querySelector('#rul-create-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = modalEl.querySelector('#rul-name').value.trim();
          const priority = parseInt(modalEl.querySelector('#rul-priority').value, 10) || 10;
          const condField = modalEl.querySelector('#rul-cond-field').value;
          const condOperator = modalEl.querySelector('#rul-cond-operator').value;
          const condValue = modalEl.querySelector('#rul-cond-value').value.trim();
          const actCategory = modalEl.querySelector('#rul-act-category').value;
          const actNormalize = modalEl.querySelector('#rul-act-normalize').value.trim();

          const conditions = [{ field: condField, operator: condOperator, value: condValue }];
          const actions = [];
          if (actCategory) actions.push({ type: 'set_category', value: actCategory });
          if (actNormalize) actions.push({ type: 'normalize_payee', value: actNormalize });

          if (actions.length === 0) {
            if (errEl) {
              errEl.textContent = 'Please specify at least one action (Assign Category or Normalize Payee).';
              errEl.style.display = 'block';
            }
            return;
          }

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const res = await store.addRuleAsync({
            name,
            priority,
            conditions,
            actions,
            enabled: true
          });

          if (res && res.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Rule Saved',
              message: `Created automation rule "${name}" in IndexedDB.`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = res?.error || 'Failed to save automation rule.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({ type: 'error', title: 'Save Failed', message: errMsg });
          }
        });
      }
    });
  }

  static openEditRuleModal(id) {
    const state = store.getState();
    const rule = (state.rules || []).find(r => r.id === id);
    if (!rule) return;

    const firstCond = (rule.conditions && rule.conditions[0]) || { field: 'description', operator: 'contains', value: '' };
    const catAct = (rule.actions || []).find(a => a.type === 'set_category');
    const normAct = (rule.actions || []).find(a => a.type === 'normalize_payee');

    Modal.openCustom('Edit Automation Rule', `
      <form id="edit-rule-form">
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Rule Name</label>
            <input type="text" id="edit-rul-name" class="form-control" value="${FormatUtil.escapeHTML(rule.name || '')}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Priority (Lower = Higher Priority)</label>
            <input type="number" id="edit-rul-priority" class="form-control" value="${rule.priority ?? 10}" required>
          </div>
        </div>

        <div class="card p-3 mb-3 bg-subtle">
          <h4 class="text-xs font-bold text-muted uppercase tracking-wider mb-2">IF Conditions (Match Transaction)</h4>
          <div class="grid-three-col gap-2 mb-2">
            <div class="form-group">
              <label class="form-label text-xs">Field</label>
              <select id="edit-rul-cond-field" class="form-control form-select">
                <option value="description" ${firstCond.field === 'description' ? 'selected' : ''}>Payee / Description</option>
                <option value="amount" ${firstCond.field === 'amount' ? 'selected' : ''}>Amount</option>
                <option value="type" ${firstCond.field === 'type' ? 'selected' : ''}>Transaction Type</option>
                <option value="category" ${firstCond.field === 'category' ? 'selected' : ''}>Existing Category</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Operator</label>
              <select id="edit-rul-cond-operator" class="form-control form-select">
                <option value="contains" ${firstCond.operator === 'contains' ? 'selected' : ''}>Contains</option>
                <option value="exact" ${firstCond.operator === 'exact' ? 'selected' : ''}>Exact Match</option>
                <option value="starts_with" ${firstCond.operator === 'starts_with' ? 'selected' : ''}>Starts With</option>
                <option value="ends_with" ${firstCond.operator === 'ends_with' ? 'selected' : ''}>Ends With</option>
                <option value="regex" ${firstCond.operator === 'regex' ? 'selected' : ''}>Regex (Safe)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Value</label>
              <input type="text" id="edit-rul-cond-value" class="form-control" value="${FormatUtil.escapeHTML(String(firstCond.value || ''))}" required>
            </div>
          </div>
        </div>

        <div class="card p-3 mb-3 bg-subtle">
          <h4 class="text-xs font-bold text-muted uppercase tracking-wider mb-2">THEN Actions (Apply Updates)</h4>
          <div class="grid-two-col gap-2">
            <div class="form-group">
              <label class="form-label text-xs">Assign Category</label>
              <select id="edit-rul-act-category" class="form-control form-select">
                <option value="">Do Not Change</option>
                <option value="Dining & Social" ${catAct?.value === 'Dining & Social' ? 'selected' : ''}>Dining & Social</option>
                <option value="Groceries" ${catAct?.value === 'Groceries' ? 'selected' : ''}>Groceries</option>
                <option value="Housing & Rent" ${catAct?.value === 'Housing & Rent' ? 'selected' : ''}>Housing & Rent</option>
                <option value="Utilities" ${catAct?.value === 'Utilities' ? 'selected' : ''}>Utilities</option>
                <option value="Infrastructure" ${catAct?.value === 'Infrastructure' ? 'selected' : ''}>Infrastructure</option>
                <option value="Software & Hardware" ${catAct?.value === 'Software & Hardware' ? 'selected' : ''}>Software & Hardware</option>
                <option value="Transportation" ${catAct?.value === 'Transportation' ? 'selected' : ''}>Transportation</option>
                <option value="General" ${catAct?.value === 'General' ? 'selected' : ''}>General</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Normalize Payee Description (Optional)</label>
              <input type="text" id="edit-rul-act-normalize" class="form-control" value="${FormatUtil.escapeHTML(normAct?.value || '')}">
            </div>
          </div>
        </div>

        <div id="edit-rul-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="edit-rul-submit-btn" class="btn btn-primary btn-sm">Update Rule</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#edit-rule-form');
      const errEl = modalEl.querySelector('#edit-rul-error');
      const submitBtn = modalEl.querySelector('#edit-rul-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = modalEl.querySelector('#edit-rul-name').value.trim();
          const priority = parseInt(modalEl.querySelector('#edit-rul-priority').value, 10) || 10;
          const condField = modalEl.querySelector('#edit-rul-cond-field').value;
          const condOperator = modalEl.querySelector('#edit-rul-cond-operator').value;
          const condValue = modalEl.querySelector('#edit-rul-cond-value').value.trim();
          const actCategory = modalEl.querySelector('#edit-rul-act-category').value;
          const actNormalize = modalEl.querySelector('#edit-rul-act-normalize').value.trim();

          const conditions = [{ field: condField, operator: condOperator, value: condValue }];
          const actions = [];
          if (actCategory) actions.push({ type: 'set_category', value: actCategory });
          if (actNormalize) actions.push({ type: 'normalize_payee', value: actNormalize });

          if (actions.length === 0) {
            if (errEl) {
              errEl.textContent = 'Please specify at least one action.';
              errEl.style.display = 'block';
            }
            return;
          }

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const res = await store.editRuleAsync(id, {
            name,
            priority,
            conditions,
            actions
          });

          if (res && res.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Rule Updated',
              message: `Updated automation rule "${name}".`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = res?.error || 'Failed to update rule.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
            Toast.show({ type: 'error', title: 'Update Failed', message: errMsg });
          }
        });
      }
    });
  }

  static openEditRuleModal(id) {
    const rule = (store.getState().rules || []).find(r => r.id === id);
    if (!rule) return;

    const firstCond = (rule.conditions && rule.conditions[0]) || { field: 'description', operator: 'contains', value: '' };
    const catAction = (rule.actions || []).find(a => a.type === 'set_category');
    const normAction = (rule.actions || []).find(a => a.type === 'normalize_payee');

    Modal.openCustom('Edit Automation Rule', `
      <form id="edit-rule-form">
        <div class="grid-two-col mb-3">
          <div class="form-group">
            <label class="form-label">Rule Name</label>
            <input type="text" id="edit-rul-name" class="form-control" value="${FormatUtil.escapeHTML(rule.name || '')}" required>
          </div>
          <div class="form-group">
            <label class="form-label">Priority (Lower = Higher Priority)</label>
            <input type="number" id="edit-rul-priority" class="form-control" value="${rule.priority ?? 10}" required>
          </div>
        </div>

        <div class="card p-3 mb-3 bg-subtle">
          <h4 class="text-xs font-bold text-muted uppercase tracking-wider mb-2">IF Conditions (Match Transaction)</h4>
          <div class="grid-three-col gap-2 mb-2">
            <div class="form-group">
              <label class="form-label text-xs">Field</label>
              <select id="edit-rul-cond-field" class="form-control form-select">
                <option value="description" ${firstCond.field === 'description' ? 'selected' : ''}>Payee / Description</option>
                <option value="amount" ${firstCond.field === 'amount' ? 'selected' : ''}>Amount</option>
                <option value="type" ${firstCond.field === 'type' ? 'selected' : ''}>Transaction Type</option>
                <option value="category" ${firstCond.field === 'category' ? 'selected' : ''}>Existing Category</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Operator</label>
              <select id="edit-rul-cond-operator" class="form-control form-select">
                <option value="contains" ${firstCond.operator === 'contains' ? 'selected' : ''}>Contains</option>
                <option value="exact" ${firstCond.operator === 'exact' ? 'selected' : ''}>Exact Match</option>
                <option value="starts_with" ${firstCond.operator === 'starts_with' ? 'selected' : ''}>Starts With</option>
                <option value="ends_with" ${firstCond.operator === 'ends_with' ? 'selected' : ''}>Ends With</option>
                <option value="regex" ${firstCond.operator === 'regex' ? 'selected' : ''}>Regex (Safe)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Value</label>
              <input type="text" id="edit-rul-cond-value" class="form-control" value="${FormatUtil.escapeHTML(String(firstCond.value || ''))}" required>
            </div>
          </div>
        </div>

        <div class="card p-3 mb-3 bg-subtle">
          <h4 class="text-xs font-bold text-muted uppercase tracking-wider mb-2">THEN Actions (Apply Updates)</h4>
          <div class="grid-two-col gap-2">
            <div class="form-group">
              <label class="form-label text-xs">Assign Category</label>
              <select id="edit-rul-act-category" class="form-control form-select">
                <option value="">Do Not Change</option>
                <option value="Dining & Social" ${catAction?.value === 'Dining & Social' ? 'selected' : ''}>Dining & Social</option>
                <option value="Groceries" ${catAction?.value === 'Groceries' ? 'selected' : ''}>Groceries</option>
                <option value="Housing & Rent" ${catAction?.value === 'Housing & Rent' ? 'selected' : ''}>Housing & Rent</option>
                <option value="Utilities" ${catAction?.value === 'Utilities' ? 'selected' : ''}>Utilities</option>
                <option value="Infrastructure" ${catAction?.value === 'Infrastructure' ? 'selected' : ''}>Infrastructure</option>
                <option value="Software & Hardware" ${catAction?.value === 'Software & Hardware' ? 'selected' : ''}>Software & Hardware</option>
                <option value="Transportation" ${catAction?.value === 'Transportation' ? 'selected' : ''}>Transportation</option>
                <option value="General" ${catAction?.value === 'General' ? 'selected' : ''}>General</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label text-xs">Normalize Payee Description (Optional)</label>
              <input type="text" id="edit-rul-act-normalize" class="form-control" value="${FormatUtil.escapeHTML(normAction?.value || '')}">
            </div>
          </div>
        </div>

        <div id="edit-rul-error" class="text-xs text-danger mb-3" style="display: none;"></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn btn-secondary btn-sm" data-modal-close>Cancel</button>
          <button type="submit" id="edit-rul-submit-btn" class="btn btn-primary btn-sm">Update Rule</button>
        </div>
      </form>
    `, (modalEl) => {
      const form = modalEl.querySelector('#edit-rule-form');
      const errEl = modalEl.querySelector('#edit-rul-error');
      const submitBtn = modalEl.querySelector('#edit-rul-submit-btn');

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const name = modalEl.querySelector('#edit-rul-name').value.trim();
          const priority = parseInt(modalEl.querySelector('#edit-rul-priority').value, 10) || 10;
          const condField = modalEl.querySelector('#edit-rul-cond-field').value;
          const condOperator = modalEl.querySelector('#edit-rul-cond-operator').value;
          const condValue = modalEl.querySelector('#edit-rul-cond-value').value.trim();
          const actCategory = modalEl.querySelector('#edit-rul-act-category').value;
          const actNormalize = modalEl.querySelector('#edit-rul-act-normalize').value.trim();

          const conditions = [{ field: condField, operator: condOperator, value: condValue }];
          const actions = [];
          if (actCategory) actions.push({ type: 'set_category', value: actCategory });
          if (actNormalize) actions.push({ type: 'normalize_payee', value: actNormalize });

          if (actions.length === 0) {
            if (errEl) {
              errEl.textContent = 'Please specify at least one action.';
              errEl.style.display = 'block';
            }
            return;
          }

          if (submitBtn) submitBtn.disabled = true;
          if (errEl) errEl.style.display = 'none';

          const res = await store.editRuleAsync(id, {
            name,
            priority,
            conditions,
            actions
          });

          if (res && res.success) {
            Modal.closeCustom();
            Toast.show({
              type: 'success',
              title: 'Rule Updated',
              message: `Updated automation rule "${name}".`
            });
          } else {
            if (submitBtn) submitBtn.disabled = false;
            const errMsg = res?.error || 'Failed to update automation rule.';
            if (errEl) {
              errEl.textContent = errMsg;
              errEl.style.display = 'block';
            }
          }
        });
      }
    });
  }

  static openPreviewModal() {
    const state = store.getState();
    const rules = state.rules || [];
    const transactions = state.transactions || [];

    const previewResult = RulesEngine.preview(rules, transactions);

    let rowsHtml = '';
    previewResult.matches.forEach(m => {
      const origCat = m.original.category || 'General';
      const proposedCat = m.proposedPatch.category || origCat;
      const origDesc = m.original.description;
      const proposedDesc = m.proposedPatch.description || origDesc;

      rowsHtml += `
        <tr>
          <td class="py-2 px-3 text-xs font-mono">${FormatUtil.escapeHTML(m.txId)}</td>
          <td class="py-2 px-3 text-xs">
            <div>${FormatUtil.escapeHTML(origDesc)}</div>
            ${proposedDesc !== origDesc ? `<div class="text-success font-bold">→ ${FormatUtil.escapeHTML(proposedDesc)}</div>` : ''}
          </td>
          <td class="py-2 px-3 text-xs">
            <div>${FormatUtil.escapeHTML(origCat)}</div>
            ${proposedCat !== origCat ? `<div class="text-success font-bold">→ ${FormatUtil.escapeHTML(proposedCat)}</div>` : ''}
          </td>
          <td class="py-2 px-3 text-xs font-medium text-primary">${FormatUtil.escapeHTML(m.ruleName)}</td>
        </tr>
      `;
    });

    let conflictsHtml = '';
    if (previewResult.conflicts.length > 0) {
      conflictsHtml = `
        <div class="card p-3 mb-3 bg-warning-subtle text-warning text-xs">
          <strong>Notice:</strong> ${previewResult.conflicts.length} transaction(s) matched multiple rules. The highest priority rule was selected.
        </div>
      `;
    }

    Modal.openCustom(`Dry-Run Rule Preview (${previewResult.matchedCount} Matches)`, `
      ${conflictsHtml}
      <div class="mb-2 text-xs text-muted">
        Simulated <strong>${rules.length}</strong> active rules across <strong>${transactions.length}</strong> transactions without modifying persistent storage.
      </div>
      <div class="table-container mb-4" style="max-height: 350px; overflow-y: auto;">
        <table class="data-table text-sm">
          <thead>
            <tr>
              <th>Tx ID</th>
              <th>Payee / Description</th>
              <th>Category</th>
              <th>Matching Rule</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || '<tr><td colspan="4" class="text-center text-muted py-6">No transactions match current active rules.</td></tr>'}
          </tbody>
        </table>
      </div>
      <div class="flex justify-end gap-2">
        <button class="btn btn-secondary btn-sm" data-modal-close>Close</button>
        ${previewResult.matchedCount > 0 ? '<button class="btn btn-primary btn-sm" data-action="apply-rules-now">Apply All Changes</button>' : ''}
      </div>
    `);
  }

  static async applyRulesBatch() {
    Modal.closeCustom();
    Toast.show({ type: 'info', title: 'Applying Rules...', message: 'Evaluating active rules against transaction ledger...' });
    const result = await store.applyRulesBatchAsync();
    Toast.show({
      type: result.success ? 'success' : 'error',
      title: result.success ? 'Rules Applied' : 'Application Failed',
      message: result.success
        ? `Successfully applied rules: updated ${result.modifiedCount} transaction(s).`
        : (result.error || 'Failed to apply rules.')
    });
  }
}
