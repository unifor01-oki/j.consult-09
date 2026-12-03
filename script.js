"use strict";
const GOLD_RATES = {
  K14: { wholesale: 575n, retail: 570n },
  K18: { wholesale: 575n, retail: 570n }
};
const GRAMS_PER_WEIGHT_TICK = 375n; // 0.01돈 = 0.0375g, g는 소수 넷째 자리까지 정수로 보관.
const RATE_DENOMINATOR = 100000n;
const number = new Intl.NumberFormat("ko-KR");
const grams = new Intl.NumberFormat("ko-KR",{minimumFractionDigits:2,maximumFractionDigits:4});
const $ = id => document.getElementById(id);
const ceilDiv = (numerator, denominator) => (numerator + denominator - 1n) / denominator;
const won = value => number.format(value) + "원";
const signedWon = value => (value > 0n ? "+" : "") + won(value);
const g = ticks => grams.format(Number(ticks) / 10000) + "g";
const don = (units, precision = 2) => {
  const places = Math.max(2, precision);
  return (Number(units) / 10 ** precision).toLocaleString("ko-KR",{
    minimumFractionDigits:places, maximumFractionDigits:places
  }) + "돈";
};

function consumerPayment(weight, settings) {
  return (weight * settings.rate.retail * settings.retail + RATE_DENOMINATOR / 2n) / RATE_DENOMINATOR;
}
function pureUnits(weight, settings) {
  return weight * settings.rate.wholesale * settings.scale / RATE_DENOMINATOR;
}
function wholesalePayment(pure, settings) {
  return pure * settings.wholesale / settings.scale;
}
function calculate(purchases, settings) {
  const measured = purchases.reduce((sum, weight) => sum + weight, 0n);
  const retailWeight = purchases.reduce((sum, weight) => sum + weight / GRAMS_PER_WEIGHT_TICK, 0n);
  const wholesaleWeight = settings.method === "total" ? measured / GRAMS_PER_WEIGHT_TICK : retailWeight;
  const settledPure = pureUnits(wholesaleWeight, settings);
  const estimatedPaid = purchases.reduce((sum, weight) => sum + consumerPayment(weight / GRAMS_PER_WEIGHT_TICK, settings), 0n);
  const paid = settings.actualPaid ?? estimatedPaid;
  const outlay = paid + settings.cost;
  const settlement = wholesalePayment(settledPure, settings);
  const needPure = outlay > 0n ? ceilDiv(outlay * settings.scale, settings.wholesale) : null;
  const needWeight = needPure === null ? null : ceilDiv(needPure * RATE_DENOMINATOR, settings.scale * settings.rate.wholesale);
  return {measured, retailWeight, wholesaleWeight, settledPure, paid, outlay, settlement, needPure, needWeight};
}

function readInput(input, places = 0, optional = false) {
  const blank = input.value === "" && !input.validity.badInput;
  const invalid = !input.validity.valid || (!optional && blank);
  input.toggleAttribute("aria-invalid", invalid);
  if (invalid) return undefined;
  if (blank) return null;
  return BigInt(Math.round(input.valueAsNumber * 10 ** places));
}
function readRows() {
  return Array.from($("weights").rows, (row, index) => {
    const input = row.querySelector("input");
    input.setAttribute("aria-label", (index + 1) + "번째 매입 실측 중량(g)");
    row.querySelector("button").setAttribute("aria-label", (index + 1) + "번째 매입 건 삭제");
    row.cells[0].textContent = index + 1;
    return {row, weight: readInput(input, 4, true)};
  });
}
function set(id, text, tone) {
  const target = $(id);
  target.textContent = text;
  if (tone) target.dataset.tone = tone;
  else delete target.dataset.tone;
}
function tone(value) { return value < 0n ? "loss" : value > 0n ? "gain" : ""; }

function showSingle(settings) {
  const profit = weight => wholesalePayment(pureUnits(weight, settings), settings) - consumerPayment(weight, settings) - settings.cost;
  const one = profit(100n);
  set("single-one", signedWon(one), tone(one));
  for (let weight = 1n; weight <= 1000n; weight++) {
    if (consumerPayment(weight, settings) > 0n && pureUnits(weight, settings) > 0n && profit(weight) >= 0n) {
      set("single-min", g(ceilDiv(weight * GRAMS_PER_WEIGHT_TICK, 100n) * 100n));
      return;
    }
  }
  set("single-min", "범위 내 없음");
}

function update() {
  const category = $("karat").value;
  const rate = GOLD_RATES[category];
  const precision = Number($("precision").value);
  const cost = readInput($("cost"), 0, true);
  const settings = {
    rate, precision, scale: 10n ** BigInt(precision), method: $("method").value,
    retail: readInput($("retail")), wholesale: readInput($("wholesale")),
    cost: cost === null ? 0n : cost,
    actualPaid: readInput($("actual-paid"), 0, true),
    actualSold: readInput($("actual-sold"), 0, true)
  };
  set("rate", category + " · 도매 " + Number(rate.wholesale) / 10 + "% · 소매 " + Number(rate.retail) / 10 + "%");
  const rows = readRows();
  const valid = !Object.values(settings).includes(undefined) && rows.every(({weight}) => weight !== undefined);
  $("error").hidden = valid;
  $("cost-row").hidden = !valid || settings.cost === 0n;
  set("paid-label", valid && settings.actualPaid !== null ? "실제 소비자 매입 합계" : "예상 소비자 매입 합계");
  for (const {row, weight} of rows) {
    const entered = weight !== null && weight !== undefined && weight > 0n;
    const basis = entered ? weight / GRAMS_PER_WEIGHT_TICK : null;
    row.cells[2].textContent = entered ? don(basis) : "—";
    row.cells[3].textContent = entered && settings.retail !== undefined ? number.format(consumerPayment(basis, settings)) : "—";
  }
  const purchases = rows.flatMap(({weight}) => weight === undefined || weight === null || weight === 0n ? [] : [weight]);
  const haveWeights = purchases.length > 0;
  const hasCostBasis = haveWeights || settings.actualPaid !== null;
  $("actual-row").hidden = !valid || !hasCostBasis || settings.actualSold === null;
  const hasTransaction = hasCostBasis || settings.cost > 0n;
  if (!valid || !hasTransaction) {
    for (const id of ["profit","minimum","gross","retail-weight","wholesale-weight","pure","paid","fees","settlement","actual-profit","needed-sale","needed-pure"]) set(id,"—");
    set("minimum-note", valid ? "중량 또는 실제 매입액을 입력하세요" : "입력값을 확인하세요");
    set("threshold-note","최소 중량은 이미 지급한 매입액을 회수하는 기준입니다. 추가로 매입하면 지급액도 함께 늘어납니다.");
    if (valid) showSingle(settings);
    else { set("single-min","—"); set("single-one","—"); }
    return;
  }

  const result = calculate(purchases, settings);
  const profit = result.settlement - result.outlay;
  set("gross", haveWeights ? g(result.measured) : "—");
  set("retail-weight", haveWeights ? don(result.retailWeight) : "—");
  set("wholesale-weight", haveWeights ? don(result.wholesaleWeight) : "—");
  set("pure", haveWeights ? don(result.settledPure, precision) : "—");
  set("paid", hasCostBasis ? won(result.paid) : "—");
  set("fees", won(settings.cost));
  set("settlement", haveWeights ? won(result.settlement) : "—");
  set("profit", haveWeights ? signedWon(profit) : "—", haveWeights ? tone(profit) : "");
  if (hasCostBasis && settings.actualSold !== null) {
    const actualProfit = settings.actualSold - result.outlay;
    set("actual-profit", signedWon(actualProfit), tone(actualProfit));
  }
  set("needed-sale", result.needPure === null ? "—" : won(wholesalePayment(result.needPure, settings)));
  set("needed-pure", result.needPure === null ? "—" : don(result.needPure, precision));
  if (result.needWeight === null) {
    set("minimum","—");
    set("minimum-note","회수할 매입액과 비용이 없습니다");
  } else if (settings.method === "total") {
    const exactWeight = result.needWeight * GRAMS_PER_WEIGHT_TICK;
    set("minimum",g(ceilDiv(exactWeight, 100n) * 100n));
    set("minimum-note","계산상 " + g(exactWeight) + " · 0.01g 저울 기준 올림");
  } else {
    set("minimum",don(result.needWeight));
    set("minimum-note","건별 절사 후 합계 기준");
  }
  set("threshold-note", settings.method === "total"
    ? "최소 중량은 현재 매입액과 비용을 회수하는 기준입니다. 추가 매입 시 지급액을 함께 반영하세요."
    : "건별 절사 후 합산하면 매입 건의 구성이 필요하므로, 손익분기는 도매에서 필요한 돈 수로 표시합니다.");
  showSingle(settings);
}

function addRow(weight = "") {
  const row = $("weights").insertRow();
  row.innerHTML = '<td></td><td><input type="number" inputmode="decimal" min="0" max="100000" step="0.0001" placeholder="0.00"></td><td class="digits"></td><td class="digits"></td><td><button type="button" class="remove">삭제</button></td>';
  const input = row.querySelector("input");
  input.value = weight;
  row.querySelector("button").addEventListener("click", () => {
    const focusRow = row.nextElementSibling || row.previousElementSibling;
    row.remove();
    if (!$("weights").rows.length) addRow().focus();
    else focusRow.querySelector("input").focus();
    update();
  });
  return input;
}
function loadExample() {
  $("calculator").reset();
  $("weights").replaceChildren();
  for (const weight of ["0.30","0.30","0.25"]) addRow(weight);
  update();
}

$("calculator").addEventListener("input", update);
$("calculator").addEventListener("change", update);
$("calculator").addEventListener("submit", event => event.preventDefault());
$("add").addEventListener("click", () => { addRow().focus(); update(); });
$("clear").addEventListener("click", () => {
  $("weights").replaceChildren();
  $("actual-paid").value = "";
  $("actual-sold").value = "";
  addRow().focus();
  update();
});
$("example").addEventListener("click", loadExample);
loadExample();
