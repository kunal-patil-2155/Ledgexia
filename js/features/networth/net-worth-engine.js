import { idbEngine } from '../../data/indexeddb.js';
import { StorageEngine } from '../../data/storage.js';
import { InvestmentEngine } from '../investments/investment-engine.js';

const storageEngine = new StorageEngine();

export class NetWorthEngine {
  static async createOtherAsset(data) {
    if (!data || !data.name || !String(data.name).trim()) {
      return { success: false, error: 'Asset name is required' };
    }
    let purchaseCostMinor, currentValuationMinor;
    try {
      purchaseCostMinor = data.purchaseCostMinor !== undefined
        ? Number(data.purchaseCostMinor)
        : InvestmentEngine.toMinorUnits(data.purchaseCost ?? 0);
      currentValuationMinor = data.currentValuationMinor !== undefined
        ? Number(data.currentValuationMinor)
        : (data.currentValuation !== undefined ? InvestmentEngine.toMinorUnits(data.currentValuation) : purchaseCostMinor);
    } catch (err) {
      return { success: false, error: err.message };
    }

    const nowIso = new Date().toISOString();
    const todayStr = nowIso.split('T')[0];
    const id = data.id || `oa_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const asset = {
      id,
      name: String(data.name).trim(),
      category: String(data.category || 'other').trim(),
      currency: String(data.currency || 'USD').toUpperCase(),
      purchaseDate: data.purchaseDate || todayStr,
      purchaseCostMinor,
      currentValuationMinor,
      valuationDate: data.valuationDate || todayStr,
      notes: String(data.notes || '').trim(),
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const valRec = {
      id: `oaval_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      assetId: id,
      valuationMinor: currentValuationMinor,
      date: asset.valuationDate,
      notes: 'Initial valuation',
      createdAt: nowIso
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['other_assets', 'other_asset_valuations', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.add('other_assets', asset);
        ctx.add('other_asset_valuations', valRec);
      }
    });

    return res.committed ? { success: true, asset } : { success: false, error: res.error };
  }

  static async updateOtherAssetValuation(assetId, data) {
    let valuationMinor;
    try {
      valuationMinor = data.valuationMinor !== undefined ? Number(data.valuationMinor) : InvestmentEngine.toMinorUnits(data.valuation ?? 0);
    } catch (err) {
      return { success: false, error: err.message };
    }
    const nowIso = new Date().toISOString();
    const date = data.date || nowIso.split('T')[0];

    const res = await storageEngine.persistEntityTransaction({
      stores: ['other_assets', 'other_asset_valuations', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('other_assets', assetId, (err, asset) => {
          if (err || !asset) { ctx.abort('Other asset not found'); return; }
          ctx.add('other_asset_valuations', {
            id: `oaval_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            assetId,
            valuationMinor,
            date,
            notes: String(data.notes || 'Manual valuation update').trim(),
            createdAt: nowIso
          });
          ctx.put('other_assets', { ...asset, currentValuationMinor: valuationMinor, valuationDate: date, updatedAt: nowIso });
        });
      }
    });

    return res.committed ? { success: true } : { success: false, error: res.error };
  }

  static computeNetWorth({ accounts = [], investments = [], otherAssets = [], liabilities = [], currency = 'USD' }) {
    let cashBankAssetsMinor = 0;
    let legacyLiabilitiesMinor = 0;

    for (const acc of accounts) {
      if ((acc.currency || 'USD') !== currency) continue;
      const balMinor = Math.round((Number(acc.balance) || 0) * 100);
      if (acc.type === 'credit' || acc.type === 'loan') {
        legacyLiabilitiesMinor += balMinor;
      } else {
        cashBankAssetsMinor += balMinor;
      }
    }

    let investmentAssetsMinor = 0;
    for (const inv of investments) {
      if (inv.status === 'active' && (inv.currency || 'USD') === currency) {
        investmentAssetsMinor += (Number(inv.currentValuationMinor) || 0);
      }
    }

    let otherAssetsMinor = 0;
    for (const oa of otherAssets) {
      if (oa.status !== 'archived' && (oa.currency || 'USD') === currency) {
        otherAssetsMinor += (Number(oa.currentValuationMinor) || 0);
      }
    }

    const activeE2Liabs = liabilities.filter(l => l.status !== 'archived' && (l.currency || 'USD') === currency);
    let totalLiabilitiesMinor = 0;
    if (activeE2Liabs.length > 0) {
      for (const l of activeE2Liabs) {
        totalLiabilitiesMinor += (Number(l.outstandingPrincipalMinor) || 0);
      }
    } else {
      totalLiabilitiesMinor = legacyLiabilitiesMinor;
    }

    const totalAssetsMinor = cashBankAssetsMinor + investmentAssetsMinor + otherAssetsMinor;
    const netWorthMinor = totalAssetsMinor - totalLiabilitiesMinor;
    const debtToAssetRatio = totalAssetsMinor > 0
      ? Math.round((totalLiabilitiesMinor / totalAssetsMinor) * 10000) / 100
      : null;

    return {
      currency,
      cashBankAssetsMinor,
      investmentAssetsMinor,
      otherAssetsMinor,
      totalAssetsMinor,
      totalLiabilitiesMinor,
      netWorthMinor,
      debtToAssetRatio
    };
  }

  static async captureSnapshot({ date, currency = 'USD', replace = false, accounts = [] }) {
    const snapshotDate = date || new Date().toISOString().split('T')[0];
    const id = `snap_${currency}_${snapshotDate}`;

    const [investments, otherAssets, liabilities] = await Promise.all([
      idbEngine.getAll('investments'),
      idbEngine.getAll('other_assets'),
      idbEngine.getAll('liabilities')
    ]);

    const nw = this.computeNetWorth({ accounts, investments, otherAssets, liabilities, currency });
    const snapshot = {
      id,
      snapshotDate,
      currency,
      cashBankAssetsMinor: nw.cashBankAssetsMinor,
      investmentAssetsMinor: nw.investmentAssetsMinor,
      otherAssetsMinor: nw.otherAssetsMinor,
      totalAssetsMinor: nw.totalAssetsMinor,
      totalLiabilitiesMinor: nw.totalLiabilitiesMinor,
      netWorthMinor: nw.netWorthMinor,
      createdAt: new Date().toISOString()
    };

    const res = await storageEngine.persistEntityTransaction({
      stores: ['net_worth_snapshots', 'meta'],
      versionUpdate: true,
      operation: (ctx) => {
        ctx.get('net_worth_snapshots', id, (err, existing) => {
          if (err) { ctx.abort(err.message); return; }
          if (existing && !replace) {
            ctx.abort(`Snapshot already exists for ${currency} on ${snapshotDate}`);
            return;
          }
          ctx.put('net_worth_snapshots', snapshot);
        });
      }
    });

    return res.committed ? { success: true, snapshot } : { success: false, error: res.error || 'Snapshot failed' };
  }
}
