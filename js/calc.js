/* ==========================================================================
   BillChung — Core Math Engine
   - 5 chế độ chia: Equal, Itemized, Exact, Percent, Shares
   - Phân bổ VAT / Phí phục vụ / Tip / Giảm giá theo tỷ lệ (pro-rata)
   - Làm tròn số nguyên VND không bao giờ lệch 1 đồng (Largest Remainder)
   - Đa người trả (Multi-payer) & Quỹ chung nhóm (__fund__)
   - Rút gọn công nợ chéo (Minimum Cash Flow Greedy Algorithm)
   ========================================================================== */

window.BillCalc = (function () {
  const FUND_ID = "__fund__";

  /**
   * Allocate `total` (integer VND) proportionally across `weights` array
   * using the Largest Remainder Method so the sum ALWAYS equals `total`.
   */
  function allocateInteger(total, entries) {
    const target = Math.round(Number(total) || 0);
    const result = {};
    if (!entries.length) return result;

    const clean = entries.map((e) => ({
      id: e.id,
      weight: Math.max(0, Number(e.weight) || 0),
    }));
    const weightSum = clean.reduce((s, e) => s + e.weight, 0);
    if (weightSum <= 0) return result;

    const exact = clean.map((e, idx) => {
      const raw = (target * e.weight) / weightSum;
      const floor = Math.floor(raw);
      return { id: e.id, floor, rem: raw - floor, idx };
    });

    let remaining = target - exact.reduce((s, e) => s + e.floor, 0);
    // Distribute remainder +1 to entries with largest fractional part (deterministic tie-break)
    const sorted = [...exact].sort((a, b) => (b.rem - a.rem) || (a.idx - b.idx));
    for (let i = 0; i < sorted.length && remaining > 0; i++) {
      sorted[i].floor += 1;
      remaining -= 1;
    }

    for (const item of exact) {
      if (item.floor !== 0) result[item.id] = (result[item.id] || 0) + item.floor;
    }
    return result;
  }

  function computeItemizedBase(items) {
    return (Array.isArray(items) ? items : []).reduce((s, it) => {
      const amt = Math.max(0, Number(it.amount) || 0);
      if (amt <= 0) return s;
      if (it.perPerson) {
        const cnt = Array.isArray(it.memberIds) ? it.memberIds.length : 0;
        return s + amt * cnt;
      }
      return s + amt;
    }, 0);
  }

  /**
   * Compute total bill in VND taking into account currency rate, items, VAT/service/discount.
   */
  function computeExpenseTotal(expense) {
    const rate = Number(expense.exchangeRate) || 1;
    let baseForeign = 0;

    if (expense.splitType === "itemized" && Array.isArray(expense.items) && expense.items.length > 0) {
      baseForeign = computeItemizedBase(expense.items);
    } else {
      baseForeign = Number(expense.subtotal ?? expense.amount) || 0;
    }

    const extra = Number(expense.extraAmount) || 0; // VAT + service fee + tip (already resolved)
    const extraPct = Number(expense.extraPercent) || 0;
    const discount = Number(expense.discountAmount) || 0;

    if (expense.subtotal != null || expense.splitType === "itemized" || extra || extraPct || discount) {
      const totalForeign = Math.max(0, baseForeign + extra + (baseForeign * extraPct) / 100 - discount);
      return Math.round(totalForeign * rate);
    }
    return Math.round((Number(expense.amount) || 0) * rate);
  }

  /**
   * Calculate exact VND share owed by each member for one expense.
   * Returns { [memberId]: integerVND } where sum === expenseTotalVND.
   */
  function computeExpenseShares(expense, groupMembers) {
    const allIds = groupMembers.map((m) => m.id);
    const totalVND = Math.round(Number(expense.totalVND ?? computeExpenseTotal(expense)) || 0);
    if (totalVND <= 0) return {};

    const type = expense.splitType || "equal";
    const split = expense.splitData || {};

    if (type === "equal") {
      const participants = (Array.isArray(expense.participants) && expense.participants.length > 0)
        ? expense.participants.filter((id) => allIds.includes(id))
        : allIds;
      const list = participants.length ? participants : allIds;
      return allocateInteger(totalVND, list.map((id) => ({ id, weight: 1 })));
    }

    if (type === "exact") {
      const entries = Object.entries(split)
        .filter(([id, val]) => allIds.includes(id) && Number(val) > 0)
        .map(([id, val]) => ({ id, weight: Number(val) }));
      return allocateInteger(totalVND, entries);
    }

    if (type === "percent") {
      const entries = Object.entries(split)
        .filter(([id, val]) => allIds.includes(id) && Number(val) > 0)
        .map(([id, val]) => ({ id, weight: Number(val) }));
      return allocateInteger(totalVND, entries);
    }

    if (type === "shares") {
      const entries = Object.entries(split)
        .filter(([id, val]) => allIds.includes(id) && Number(val) > 0)
        .map(([id, val]) => ({ id, weight: Number(val) }));
      return allocateInteger(totalVND, entries);
    }

    if (type === "itemized") {
      const items = Array.isArray(expense.items) ? expense.items : [];
      const memberRaw = {};
      for (const it of items) {
        const amt = Math.max(0, Number(it.amount) || 0);
        if (amt <= 0) continue;
        if (it.perPerson) {
          const users = Array.isArray(it.memberIds)
            ? it.memberIds.filter((id) => allIds.includes(id))
            : [];
          if (!users.length) continue;
          for (const id of users) {
            memberRaw[id] = (memberRaw[id] || 0) + amt;
          }
        } else {
          const users = (Array.isArray(it.memberIds) && it.memberIds.length > 0)
            ? it.memberIds.filter((id) => allIds.includes(id))
            : allIds;
          if (!users.length) continue;
          const per = amt / users.length;
          for (const id of users) {
            memberRaw[id] = (memberRaw[id] || 0) + per;
          }
        }
      }
      const entries = Object.entries(memberRaw)
        .filter(([, val]) => val > 0)
        .map(([id, val]) => ({ id, weight: val }));
      // Pro-rata distributes VAT/fee/tip & discount automatically via totalVND!
      return allocateInteger(totalVND, entries);
    }

    return allocateInteger(totalVND, allIds.map((id) => ({ id, weight: 1 })));
  }

  /**
   * Simplify debts using Greedy Minimum Cash Flow algorithm.
   * Balances: positive = creditor (is owed money), negative = debtor (owes money).
   * Returns array of { from, to, amount } sorted largest first.
   */
  function simplifyDebts(balances) {
    const creditors = [];
    const debtors = [];

    for (const [id, raw] of Object.entries(balances)) {
      const val = Math.round(raw);
      if (val > 0) creditors.push({ id, amount: val });
      else if (val < 0) debtors.push({ id, amount: -val });
    }

    creditors.sort((a, b) => b.amount - a.amount);
    debtors.sort((a, b) => b.amount - a.amount);

    const txns = [];
    let i = 0;
    let j = 0;
    while (i < debtors.length && j < creditors.length) {
      const amt = Math.min(debtors[i].amount, creditors[j].amount);
      if (amt > 0) {
        txns.push({ from: debtors[i].id, to: creditors[j].id, amount: amt });
      }
      debtors[i].amount -= amt;
      creditors[j].amount -= amt;
      if (debtors[i].amount === 0) i++;
      if (creditors[j].amount === 0) j++;
    }

    return txns.sort((a, b) => b.amount - a.amount);
  }

  /**
   * Direct pairwise debts (netting each pair A<->B individually without multi-hop simplification).
   */
  function computeDirectDebts(pairNet) {
    const txns = [];
    const seen = new Set();
    for (const key of Object.keys(pairNet)) {
      const [a, b] = key.split("::");
      const canon = a < b ? `${a}::${b}` : `${b}::${a}`;
      if (seen.has(canon)) continue;
      seen.add(canon);
      const ab = Math.round((pairNet[`${a}::${b}`] || 0) - (pairNet[`${b}::${a}`] || 0));
      if (ab > 0) {
        // a owes b
        txns.push({ from: a, to: b, amount: ab });
      } else if (ab < 0) {
        txns.push({ from: b, to: a, amount: -ab });
      }
    }
    return txns.sort((a, b) => b.amount - a.amount);
  }

  /**
   * Full group financial summary including:
   * - totalSpent, paidByMember, consumedByMember, balances
   * - expenseShares map
   * - simplifiedDebts & directDebts (with comparison stats)
   * - categoryTotals & dailyTotals
   * - fundTotalIn, fundSpent, fundBalance, fundByMember
   */
  function computeGroupSummary(group) {
    const members = group.members || [];
    const memberIds = members.map((m) => m.id);
    const paidByMember = {};
    const consumedByMember = {};
    const balances = {};
    const fundByMember = {};

    for (const id of memberIds) {
      paidByMember[id] = 0;
      consumedByMember[id] = 0;
      balances[id] = 0;
      fundByMember[id] = 0;
    }

    let totalSpent = 0;
    let fundTotalIn = 0;
    let fundSpent = 0;
    const categoryTotals = {};
    const dailyTotals = {};
    const expenseShares = {};
    const pairNet = {}; // pairNet["debtor::creditor"] = amount debtor owes creditor
    let rawEdgesCount = 0;

    // 1. Fund contributions (Đóng quỹ nhóm)
    if (group.fundEnabled && Array.isArray(group.fundContributions)) {
      for (const c of group.fundContributions) {
        const amt = Math.round(Number(c.amount) || 0);
        if (amt <= 0) continue;
        if (memberIds.includes(c.memberId)) {
          fundByMember[c.memberId] = (fundByMember[c.memberId] || 0) + amt;
          fundTotalIn += amt;
        }
      }
    }

    // 2. Expenses
    for (const exp of group.expenses || []) {
      const totalVND = Math.round(Number(exp.totalVND ?? computeExpenseTotal(exp)) || 0);
      totalSpent += totalVND;

      const cat = exp.category || "other";
      categoryTotals[cat] = (categoryTotals[cat] || 0) + totalVND;
      if (exp.date) {
        dailyTotals[exp.date] = (dailyTotals[exp.date] || 0) + totalVND;
      }

      const shares = computeExpenseShares({ ...exp, totalVND }, members);
      expenseShares[exp.id] = shares;

      for (const [mid, amt] of Object.entries(shares)) {
        if (memberIds.includes(mid)) {
          consumedByMember[mid] += amt;
          balances[mid] -= amt;
        }
      }

      // Normalize payers so sum === totalVND
      const rawPayers = Array.isArray(exp.payers) && exp.payers.length > 0
        ? exp.payers.filter((p) => Number(p.amount) > 0)
        : [];
      const payerSum = rawPayers.reduce((s, p) => s + Number(p.amount), 0);
      const normPayers = rawPayers.length
        ? allocateInteger(totalVND, rawPayers.map((p) => ({ id: p.memberId, weight: Number(p.amount) })))
        : (memberIds[0] ? { [memberIds[0]]: totalVND } : {});

      // Track individual paid amounts & fund usage
      for (const [pid, pAmt] of Object.entries(normPayers)) {
        if (pid === FUND_ID) {
          fundSpent += pAmt;
        } else if (memberIds.includes(pid)) {
          paidByMember[pid] += pAmt;
          balances[pid] += pAmt;
        }
      }

      // Direct pairwise graph (for non-simplified view)
      const nonFundTotal = Object.entries(normPayers)
        .filter(([pid]) => pid !== FUND_ID && memberIds.includes(pid))
        .reduce((s, [, a]) => s + a, 0);

      if (nonFundTotal > 0 && payerSum >= 0) {
        for (const [debtorId, shareAmt] of Object.entries(shares)) {
          for (const [creditorId, paidAmt] of Object.entries(normPayers)) {
            if (creditorId === FUND_ID || creditorId === debtorId || !memberIds.includes(creditorId)) continue;
            const edge = (shareAmt * paidAmt) / totalVND;
            if (edge > 0.5) {
              const key = `${debtorId}::${creditorId}`;
              pairNet[key] = (pairNet[key] || 0) + edge;
              rawEdgesCount++;
            }
          }
        }
      }
    }

    // 3. Reconcile Shared Fund into individual balances!
    // Each member who contributed to the fund has already effectively paid `fundContrib`.
    // Whatever remains in the fund (fundTotalIn - fundSpent) belongs proportionally to contributors.
    const fundBalance = fundTotalIn - fundSpent;
    let fundRefundShares = {};
    if (group.fundEnabled && fundTotalIn > 0) {
      // Credit each contributor for their contribution
      for (const [mid, amt] of Object.entries(fundByMember)) {
        if (amt > 0) {
          balances[mid] += amt;
        }
      }
      // If surplus remains, allocate back to contributors proportionally so net stays exact
      const contribEntries = Object.entries(fundByMember)
        .filter(([, amt]) => amt > 0)
        .map(([id, amt]) => ({ id, weight: amt }));
      if (fundBalance > 0 && contribEntries.length > 0) {
        fundRefundShares = allocateInteger(fundBalance, contribEntries);
        for (const [mid, amt] of Object.entries(fundRefundShares)) {
          balances[mid] -= amt;
        }
      }
    }
    // Always reconcile any fund deficit (even if fundTotalIn === 0 or fundEnabled was toggled off after spending)
    if (fundBalance < 0 && memberIds.length > 0) {
      const defShares = allocateInteger(-fundBalance, memberIds.map((id) => ({ id, weight: 1 })));
      for (const [mid, amt] of Object.entries(defShares)) {
        balances[mid] += amt;
      }
    }

    // 4. Settlements (Thanh toán trả nợ đã xác nhận)
    const settledIn = {};
    const settledOut = {};
    for (const id of memberIds) {
      settledIn[id] = 0;
      settledOut[id] = 0;
    }
    for (const st of group.settlements || []) {
      if (st.status === "pending_confirm") continue;
      const amt = Math.round(Number(st.amount) || 0);
      if (amt <= 0) continue;
      if (memberIds.includes(st.from) && memberIds.includes(st.to)) {
        balances[st.from] += amt;
        balances[st.to] -= amt;
        settledOut[st.from] += amt;
        settledIn[st.to] += amt;
        const key = `${st.from}::${st.to}`;
        pairNet[key] = (pairNet[key] || 0) - amt;
      }
    }

    // Round balances & guarantee tiny rounding residual === 0
    let balanceResidual = 0;
    for (const id of memberIds) {
      balances[id] = Math.round(balances[id]);
      balanceResidual += balances[id];
    }
    if (balanceResidual !== 0 && memberIds.length > 0) {
      const targetId = memberIds.reduce((a, b) => Math.abs(balances[a]) >= Math.abs(balances[b]) ? a : b);
      balances[targetId] -= balanceResidual;
    }

    const simplifiedDebts = simplifyDebts(balances);
    const directDebts = computeDirectDebts(pairNet);

    return {
      totalSpent,
      paidByMember,
      consumedByMember,
      balances,
      settledIn,
      settledOut,
      expenseShares,
      simplifiedDebts,
      directDebts,
      rawEdgesCount,
      categoryTotals,
      dailyTotals,
      fundTotalIn,
      fundSpent,
      fundBalance,
      fundByMember,
      fundRefundShares,
    };
  }

  /**
   * Optional rounding helper for cash payments (e.g., nearest 1.000đ) while previewing.
   */
  function roundNearest(amount, step = 1000) {
    return Math.round(amount / step) * step;
  }

  return {
    FUND_ID,
    allocateInteger,
    computeItemizedBase,
    computeExpenseTotal,
    computeExpenseShares,
    simplifyDebts,
    computeDirectDebts,
    computeGroupSummary,
    roundNearest,
  };
})();
