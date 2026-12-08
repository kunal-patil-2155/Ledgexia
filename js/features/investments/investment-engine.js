import { StorageEngine } from '../../data/storage.js';

const storageEngine = new StorageEngine();

export const INVESTMENT_CATEGORIES = ['stock', 'mutual_fund', 'etf', 'fixed_deposit', 'bond', 'gold', 'other'];

export class InvestmentEngine {
  static toMinorUnits(amount) {
    const num = Number(amount);
    if (!Number.isFinite(num) || num < 0) throw new Error('Monetary amount must be a non-negative finite number');
    return Math.round(num * 100);
  }

  static async createInvestment(data) {
    if (!data || !data.name || !String(data.name).trim()) {
      return { success: false, error: 'Investment name is required' };
    }
    const quantity = Number(data.quantity ?? 0);
    if (!Number.isFinite(quantity) || quantity < 0) {
      return { success: false, error: 'Quantity must be a non-negative number' };
    }

    let investedAmountMinor, currentValuationMinor, purchasePriceMinor;
    try {
      investedAmountMinor = data.investedAmountMinor !== undefined
        ? Number(data.investedAmountMinor)
        : this.toMinorUnits(data.investedAmount ?? 0);
      currentValuationMinor = data.currentValuationMinor !== undefined
        ? Number(data.currentValuationMinor)
        : (data.currentValuation !== undefined ? this.toMinorUnits(data.currentValuation) : investedAmountMinor);
      purchasePriceMinor = data.purchasePriceMinor !== undefined
        ? Number(data.purchasePriceMinor)
        : (data.purchasePrice !== undefined ? this.toMinorUnits(data.purchasePrice) : (quantity > 0 ? Math.round(investedAmountMinor / quantity) : investedAmountMinor));
    } catch (err) {
      return { success: false, error: err.message };
    }

    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];
    const id = data.id || `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const currency = String(data.currency || 'USD').toUpperCase();

    const investment = {
      id,
      name: String(data.name).trim(),
      category: String(data.category || 'other').trim(),
      institution: String(data.institution || '').trim(),
      currency,
      quantity,
      purchasePriceMinor,
      investedAmountMinor,
      currentValuationMinor,
      realizedGainMinor: 0,
      purchaseDate: data.purchaseDate || todayStr,
      valuationDate: data.valuationDate || todayStr,
      notes: String(data.notes || '').trim(),
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const initTx = {
      id: `itx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      investmentId: id,
      type: 'purchase',
      quantity,
      priceMinor: purchasePriceMinor,
      amountMinor: investedAmountMinor,
      realizedGainMinor: 0,
      date: investment.purchaseDate,
      notes: 'Initial purchase',
      createdAt: nowIso
    };

    const initVal = {
      id: `ival_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      investmentId: id,
      valuationMinor: currentValuationMinor,
      date: investment.valuationDate,
      notes: 'Initial valuation',
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['investments', 'investment_transactions', 'investment_valuations', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.add('investments', investment);
        ctx.add('investment_transactions', initTx);
        ctx.add('investment_valuations', initVal);
      }
    });

    return res.committed
      ? { success: true, investment, version: res.version }
      : { success: false, error: res.error || 'Failed to create investment' };
  }

  static async recordPurchase(investmentId, data) {
    const quantity = Number(data.quantity ?? 0);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { success: false, error: 'Purchase quantity must be positive' };
    }
    let amountMinor;
    try {
      amountMinor = data.amountMinor !== undefined ? Number(data.amountMinor) : this.toMinorUnits(data.amount ?? 0);
    } catch (err) {
      return { success: false, error: err.message };
    }
    if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
      return { success: false, error: 'Purchase amount must be positive' };
    }

    const nowIso = new Date().toISOString();
    const date = data.date || nowIso.split('T')[0];
    const txRec = {
      id: `itx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      investmentId,
      type: 'purchase',
      quantity,
      priceMinor: Math.round(amountMinor / quantity),
      amountMinor,
      realizedGainMinor: 0,
      date,
      notes: String(data.notes || 'Additional purchase').trim(),
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['investments', 'investment_transactions', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('investments', investmentId, (err, inv) => {
          if (err || !inv) { ctx.abort('Investment not found'); return; }
          if (inv.status === 'closed') { ctx.abort('Cannot purchase on closed investment'); return; }
          ctx.add('investment_transactions', txRec);
          ctx.put('investments', {
            ...inv,
            quantity: inv.quantity + quantity,
            investedAmountMinor: inv.investedAmountMinor + amountMinor,
            currentValuationMinor: inv.currentValuationMinor + amountMinor,
            status: 'active',
            updatedAt: nowIso
          });
        });
      }
    });

    return res.committed ? { success: true, transaction: txRec } : { success: false, error: res.error };
  }

  static async recordSale(investmentId, data) {
    const quantity = Number(data.quantity ?? 0);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return { success: false, error: 'Sale quantity must be positive' };
    }
    let saleAmountMinor;
    try {
      saleAmountMinor = data.saleAmountMinor !== undefined ? Number(data.saleAmountMinor) : this.toMinorUnits(data.saleAmount ?? 0);
    } catch (err) {
      return { success: false, error: err.message };
    }
    if (!Number.isInteger(saleAmountMinor) || saleAmountMinor < 0) {
      return { success: false, error: 'Sale amount cannot be negative' };
    }

    const nowIso = new Date().toISOString();
    const date = data.date || nowIso.split('T')[0];
    let computedGainMinor = 0;

    const res = await storageEngine.persistEntityTransaction({
      stores: ['investments', 'investment_transactions', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('investments', investmentId, (err, inv) => {
          if (err || !inv) { ctx.abort('Investment not found'); return; }
          if (quantity > inv.quantity + 1e-9) { ctx.abort('Sale quantity exceeds available holdings'); return; }

          const ratio = inv.quantity > 0 ? Math.min(1, quantity / inv.quantity) : 1;
          const costBasisSoldMinor = Math.round(inv.investedAmountMinor * ratio);
          computedGainMinor = saleAmountMinor - costBasisSoldMinor;

          const remainingQty = Math.max(0, inv.quantity - quantity);
          const remainingInvestedMinor = Math.max(0, inv.investedAmountMinor - costBasisSoldMinor);
          const remainingValMinor = remainingQty === 0 ? 0 : Math.max(0, Math.round(inv.currentValuationMinor * (1 - ratio)));

          ctx.add('investment_transactions', {
            id: `itx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            investmentId,
            type: 'sale',
            quantity,
            priceMinor: Math.round(saleAmountMinor / quantity),
            amountMinor: saleAmountMinor,
            realizedGainMinor: computedGainMinor,
            date,
            notes: String(data.notes || 'Sale').trim(),
            createdAt: nowIso
          });

          ctx.put('investments', {
            ...inv,
            quantity: remainingQty,
            investedAmountMinor: remainingInvestedMinor,
            currentValuationMinor: remainingValMinor,
            realizedGainMinor: (inv.realizedGainMinor || 0) + computedGainMinor,
            status: remainingQty === 0 ? 'sold' : 'active',
            updatedAt: nowIso
          });
        });
      }
    });

    return res.committed
      ? { success: true, realizedGainMinor: computedGainMinor }
      : { success: false, error: res.error || 'Sale failed' };
  }

  static async updateValuation(investmentId, data) {
    let valuationMinor;
    try {
      valuationMinor = data.valuationMinor !== undefined ? Number(data.valuationMinor) : this.toMinorUnits(data.valuation ?? 0);
    } catch (err) {
      return { success: false, error: err.message };
    }
    if (!Number.isInteger(valuationMinor) || valuationMinor < 0) {
      return { success: false, error: 'Valuation cannot be negative' };
    }

    const nowIso = new Date().toISOString();
    const date = data.date || nowIso.split('T')[0];

    const res = await storageEngine.persistEntityTransaction({
      stores: ['investments', 'investment_valuations', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('investments', investmentId, (err, inv) => {
          if (err || !inv) { ctx.abort('Investment not found'); return; }
          ctx.add('investment_valuations', {
            id: `ival_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            investmentId,
            valuationMinor,
            date,
            notes: String(data.notes || 'Manual valuation update').trim(),
            createdAt: nowIso
          });
          ctx.put('investments', {
            ...inv,
            currentValuationMinor: valuationMinor,
            valuationDate: date,
            updatedAt: nowIso
          });
        });
      }
    });

    return res.committed ? { success: true } : { success: false, error: res.error };
  }

  static async closeInvestment(investmentId) {
    const res = await storageEngine.persistEntityTransaction({
      stores: ['investments', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('investments', investmentId, (err, inv) => {
          if (err || !inv) { ctx.abort('Investment not found'); return; }
          ctx.put('investments', { ...inv, status: 'closed', updatedAt: new Date().toISOString() });
        });
      }
    });
    return res.committed ? { success: true } : { success: false, error: res.error };
  }

  static computePortfolioSummary(investments = []) {
    const byCurrency = {};
    const ensureCur = (cur) => {
      if (!byCurrency[cur]) {
        byCurrency[cur] = {
          currency: cur,
          totalInvestedMinor: 0,
          totalValuationMinor: 0,
          unrealizedGainMinor: 0,
          realizedGainMinor: 0,
          overallGainMinor: 0,
          returnPercent: null,
          activeCount: 0,
          byCategory: {}
        };
      }
      return byCurrency[cur];
    };

    for (const inv of investments) {
      const cur = inv.currency || 'USD';
      const bucket = ensureCur(cur);
      bucket.realizedGainMinor += (Number(inv.realizedGainMinor) || 0);

      if (inv.status === 'active') {
        const invested = Number(inv.investedAmountMinor) || 0;
        const val = Number(inv.currentValuationMinor) || 0;
        bucket.totalInvestedMinor += invested;
        bucket.totalValuationMinor += val;
        bucket.unrealizedGainMinor += (val - invested);
        bucket.activeCount++;

        const cat = inv.category || 'other';
        if (!bucket.byCategory[cat]) bucket.byCategory[cat] = { investedMinor: 0, valuationMinor: 0 };
        bucket.byCategory[cat].investedMinor += invested;
        bucket.byCategory[cat].valuationMinor += val;
      }
    }

    for (const b of Object.values(byCurrency)) {
      b.overallGainMinor = b.unrealizedGainMinor + b.realizedGainMinor;
      b.returnPercent = b.totalInvestedMinor > 0
        ? Math.round((b.unrealizedGainMinor / b.totalInvestedMinor) * 10000) / 100
        : null;
    }

    return byCurrency;
  }
}
