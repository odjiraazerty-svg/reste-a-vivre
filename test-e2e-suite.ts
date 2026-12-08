import { randomUUID } from 'crypto';
import { RavFormulas, RavPockets } from './packages/engine/src';

const API_BASE = 'http://localhost:4000';

async function runTestSuite() {
  console.log('====================================================');
  console.log('🧪 LANCEMENT DU TEST COMPLET BUDGÉO (ENGINE + API) 🧪');
  console.log('====================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(title: string, condition: boolean, details?: string) {
    if (condition) {
      console.log(`  ✅ [PASS] ${title}`);
      passed++;
    } else {
      console.error(`  ❌ [FAIL] ${title} ${details ? '(' + details + ')' : ''}`);
      failed++;
    }
  }

  // ----------------------------------------------------
  // SECTION 1 : TESTS DU MOTEUR MATHÉMATIQUE (@rav/engine)
  // ----------------------------------------------------
  console.log('--- 1. Tests Unitaires : Moteur Métier Pure Math ---');

  // Test 1.1: Calcul RAV Mensuel Initial
  const ravm = RavFormulas.calculateInitialRavM(2500, 840, 200);
  assert('Calcul RAVm Initial : 2500 - (840 + 200) = 1460€', ravm === 1460, `Obtenu: ${ravm}`);

  // Test 1.2: Metrics de Cycle
  const metrics = RavFormulas.computeCycleMetrics(28, new Date('2026-11-20'));
  assert('Cycle métriques : jours restants valides (> 0)', metrics.remainingDays > 0, `Jours restants: ${metrics.remainingDays}`);

  // Test 1.3: Calcul RAV Quotidien Dynamique
  const dailyWeekday = RavFormulas.calculateDailyRav({
    initialRavM: 1460,
    totalSpentPriorInCycle: 0,
    remainingDays: 10,
    strategy: 'DYNAMIC_WEIGHT',
    isWeekendToday: false
  });
  assert('Calcul RAV/j jour ouvré supérieur à 0', dailyWeekday > 0, `Budget: ${dailyWeekday}€`);

  const dailyWeekend = RavFormulas.calculateDailyRav({
    initialRavM: 1460,
    totalSpentPriorInCycle: 0,
    remainingDays: 10,
    strategy: 'DYNAMIC_WEIGHT',
    isWeekendToday: true
  });
  assert('Calcul RAV/j week-end avec pondération 2.0x supérieur au jour ouvré', dailyWeekend > dailyWeekday, `Week-end: ${dailyWeekend}€ vs Semaine: ${dailyWeekday}€`);

  // Test 1.4: Distribution des Poches
  const defaultPockets = RavPockets.getDefaultPockets();
  assert('Poches par défaut au nombre de 4 (Alimentation, Plaisir, Transport, Imprévu)', defaultPockets.length === 4);
  const distributed = RavPockets.distributeDynamic(100, defaultPockets);
  const totalDistributed = distributed.reduce((sum, p) => sum + p.allocatedAmount, 0);
  assert('Distribution des 4 poches égale à 100% de la somme allouée (100€)', Math.abs(totalDistributed - 100) < 0.01, `Total: ${totalDistributed}`);

  // Test 1.5: Fréquences de paie (Jour / Semaine / Quinzaine / Mois) + Provision & Rollover
  const weeklyMetrics = RavFormulas.computeCycleMetricsForSchedule(
    { payFrequency: 'WEEKLY', payDayOfWeek: 5 },
    new Date(2026, 11, 7) // Lundi 7 déc 2026
  );
  assert('Cycle Hebdomadaire = 7 jours exacts', weeklyMetrics.totalDays === 7, `totalDays: ${weeklyMetrics.totalDays}`);

  const biweeklyMetrics = RavFormulas.computeCycleMetricsForSchedule(
    { payFrequency: 'BIWEEKLY', payAnchorDate: '2026-12-01' },
    new Date(2026, 11, 7)
  );
  assert('Cycle Quinzaine (14j) = 14 jours exacts', biweeklyMetrics.totalDays === 14, `totalDays: ${biweeklyMetrics.totalDays}`);

  const semiMonthlyMetrics = RavFormulas.computeCycleMetricsForSchedule(
    { payFrequency: 'SEMI_MONTHLY' },
    new Date(2026, 11, 7)
  );
  assert('Cycle Quinzaine fixe (1er-15) = 15 jours', semiMonthlyMetrics.totalDays === 15, `totalDays: ${semiMonthlyMetrics.totalDays}`);

  const weeklyBudget = RavFormulas.calculateCycleBudget({
    incomePerPay: 50000,
    monthlyFixedCharges: 40000,
    monthlySanctuarySavings: 20000,
    payFrequency: 'WEEKLY'
  });
  assert(
    'Provision Hebdo (÷4) : 50000 - (10000 + 5000) = 35000',
    weeklyBudget.fixedChargesProvision === 10000 && weeklyBudget.cycleBudget === 35000,
    JSON.stringify(weeklyBudget)
  );

  const dailyRolloverCalc = RavFormulas.calculateDailyModeBudget({
    monthlyFixedCharges: 26000, // 1000/j sur 26j
    monthlySanctuarySavings: 13000, // 500/j sur 26j
    workingDaysPerMonth: 26,
    enableRollover: true,
    rolloverStartDate: '2026-12-06',
    dailyIncomesByDate: {
      '2026-12-06': 8000, // net = 8000 - 1500 = 6500
      '2026-12-07': 6000  // net = 6000 - 1500 = 4500
    },
    expensesByDate: {
      '2026-12-06': 4000  // surplus veille = +2500
    },
    referenceDate: new Date(2026, 11, 7)
  });
  assert(
    'Mode Journalier (100% Réel) : Encaissements + Rollover automatique (+2500 -> 7000 dispo)',
    dailyRolloverCalc.rolloverFromPreviousDays === 2500 && dailyRolloverCalc.totalAvailableToday === 7000,
    JSON.stringify(dailyRolloverCalc)
  );

  const restDayCalc = RavFormulas.calculateDailyModeBudget({
    monthlyFixedCharges: 26000,
    monthlySanctuarySavings: 13000,
    workingDaysPerMonth: 26,
    enableRollover: true,
    rolloverStartDate: '2026-12-06',
    dailyIncomesByDate: {
      '2026-12-06': 8000 // net = 6500, dépensé = 4000 -> report = 2500 ; le 07/12 = 0 (repos)
    },
    expensesByDate: {
      '2026-12-06': 4000
    },
    referenceDate: new Date(2026, 11, 7)
  });
  assert(
    'Mode Journalier (Jour de repos = 0 encaissé) : 0 prélevé et 2500 de report réel conservés',
    restDayCalc.todayIncome === 0 && restDayCalc.fixedChargesProvisionToday === 0 && restDayCalc.totalAvailableToday === 2500,
    JSON.stringify(restDayCalc)
  );

  // ----------------------------------------------------
  // SECTION 2 : TESTS DE L'API REST FASTIFY & POSTGRESQL
  // ----------------------------------------------------
  console.log('\n--- 2. Tests d\'Intégration : API Fastify & PostgreSQL ---');

  // Test 2.1: Healthcheck
  const healthRes = await fetch(`${API_BASE}/health`);
  const health = await healthRes.json();
  assert('Healthcheck : HTTP 200 et service Budgéo', healthRes.status === 200 && health.service.includes('Budgéo'), `Service: ${health.service}`);

  // Test 2.2: Création de compte (Register)
  const testId = `test_user_${Date.now()}`;
  const regRes = await fetch(`${API_BASE}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: testId, password: 'StrongPassword123!' })
  });
  const regData = await regRes.json();
  assert('Création de compte avec pseudo sans email (HTTP 200 + Token)', regRes.status === 200 && !!regData.token, JSON.stringify(regData));
  const token = regData.token;

  // Test 2.3: Connexion (Login)
  const loginRes = await fetch(`${API_BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: testId, password: 'StrongPassword123!' })
  });
  const loginData = await loginRes.json();
  assert('Connexion avec les identifiants créés (HTTP 200 + Token)', loginRes.status === 200 && !!loginData.token);

  // Test 2.4: Calibration d'un cycle financier
  const calibRes = await fetch(`${API_BASE}/api/v1/cycles/calibrate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      payDayOfMonth: 28,
      declaredNetIncome: 2800,
      sanctuarySavings: 300,
      weekendStrategy: 'DYNAMIC_WEIGHT',
      fixedCharges: [
        { label: 'Loyer & Charges', amount: 850, category: 'LOGEMENT' },
        { label: 'Électricité / Eau', amount: 120, category: 'ENERGIE' },
        { label: 'Abonnements Télécom', amount: 45, category: 'TELECOM' }
      ]
    })
  });
  const calibData = await calibRes.json();
  assert('Calibration du Cycle budgétaire (Revenus: 2800€, Charges: 1015€, Épargne: 300€)', calibRes.status === 200 && !!calibData.cycle, JSON.stringify(calibData));

  // Test 2.5: Récupération du cycle actuel
  const cycleRes = await fetch(`${API_BASE}/api/v1/cycles/current`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const cycleData = await cycleRes.json();
  const activeRavM = Number(cycleData.cycle?.initialRavM ?? cycleData.cycle?.initial_rav_m);
  assert('Lecture du cycle actif : RAVm calculé = 1485€ (2800 - 1015 - 300)', cycleRes.status === 200 && activeRavM === 1485, `Initial RAVm: ${activeRavM}, Données: ${JSON.stringify(cycleData)}`);

  // Test 2.6: Enregistrement d'une dépense 2-Taps
  const expenseRes = await fetch(`${API_BASE}/api/v1/expenses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      amount: 42.50,
      pocketKey: 'Déjeuner',
      label: 'Courses Marché Frais',
      clientSyncId: randomUUID()
    })
  });
  const expenseData = await expenseRes.json();
  assert('Ajout instantané d\'une dépense (42.50€ dans Déjeuner)', expenseRes.status === 200 && !!expenseData.expense);

  // Test 2.7: Synchronisation par lot hors-ligne (Offline-First sync)
  const batchRes = await fetch(`${API_BASE}/api/v1/expenses/batch-sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      expenses: [
        { clientSyncId: randomUUID(), pocketKey: 'Mobilité', amount: 15.00, label: 'Ticket Métro' },
        { clientSyncId: randomUUID(), pocketKey: 'Plaisirs', amount: 9.80, label: 'Café & Pâtisserie' }
      ]
    })
  });
  const batchData = await batchRes.json();
  assert('Synchronisation par lot Offline-First (2 dépenses locales intégrées)', batchRes.status === 200 && batchData.insertedCount === 2, JSON.stringify(batchData));

  // Test 2.8: Récupération du Nudge IA du jour
  const nudgeRes = await fetch(`${API_BASE}/api/v1/ai/nudge-of-the-day`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const nudgeData = await nudgeRes.json();
  const nudge = nudgeData.nudge;
  assert('Génération du conseil comportemental Nudge IA', nudgeRes.status === 200 && !!nudge?.title && !!nudge?.message, JSON.stringify(nudge));

  // Test 2.9: Calibration Mode Journalier (100% Argent Réel) + encaissements multiples le même jour
  const dailyCalibRes = await fetch(`${API_BASE}/api/v1/cycles/calibrate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      payFrequency: 'DAILY',
      declaredNetIncome: 0,
      totalFixedCharges: 26000,
      sanctuarySavings: 13000,
      workingDaysPerMonth: 26,
      enableDailyRollover: true
    })
  });
  const dailyCalibData = await dailyCalibRes.json();
  assert(
    'Calibration Mode Journalier 100% Argent Réel (Part loyer: 1000/j, Épargne: 500/j)',
    dailyCalibRes.status === 200 && dailyCalibData.payFrequency === 'DAILY' && Number(dailyCalibData.fixedChargesProvision) === 1000,
    JSON.stringify(dailyCalibData)
  );

  // Encaissement 1 : Tâche matin (3000)
  const inc1Res = await fetch(`${API_BASE}/api/v1/cycles/daily-income`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      amount: 3000,
      note: 'Tâche 1 - Livraison',
      clientSyncId: randomUUID()
    })
  });
  const inc1Data = await inc1Res.json();
  // Encaissement 2 : Tâche après-midi (4500) -> cumul = 7500 le même jour !
  const inc2Res = await fetch(`${API_BASE}/api/v1/cycles/daily-income`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      amount: 4500,
      note: 'Tâche 2 - Prestation',
      clientSyncId: randomUUID()
    })
  });
  const inc2Data = await inc2Res.json();
  assert(
    'Encaissements multiples le même jour (3000 + 4500)',
    inc1Res.status === 200 && inc2Res.status === 200 && inc1Data.success && inc2Data.success,
    JSON.stringify({ inc1Data, inc2Data })
  );

  const dailyCycleRes = await fetch(`${API_BASE}/api/v1/cycles/current`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  const dailyCycleData = await dailyCycleRes.json();
  assert(
    'Cumul journalier réel (3000 + 4500 = 7500 - 1500 prélevé 1×/j = 6000 dispo)',
    dailyCycleRes.status === 200 && dailyCycleData.cycle?.payFrequency === 'DAILY' && Number(dailyCycleData.dailyRav) === 6000 && dailyCycleData.dailyIncomes?.length === 2,
    JSON.stringify({ dailyRav: dailyCycleData.dailyRav, count: dailyCycleData.dailyIncomes?.length })
  );

  // Test 2.10: Mode Saisie Libre (changement de mode + dépense libre sans poche)
  const modeRes = await fetch(`${API_BASE}/api/v1/auth/tracking-mode`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({ trackingMode: 'FREE' })
  });
  const modeData = await modeRes.json();
  assert(
    'Basculement en mode Saisie Libre (trackingMode = FREE)',
    modeRes.status === 200 && modeData.trackingMode === 'FREE',
    JSON.stringify(modeData)
  );

  const freeExpRes = await fetch(`${API_BASE}/api/v1/expenses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      pocketKey: 'FREE',
      amount: 1200,
      label: 'Pharmacie',
      clientSyncId: randomUUID()
    })
  });
  const freeExpData = await freeExpRes.json();
  assert(
    'Enregistrement d\'une dépense libre sans poche (Pharmacie: 1200)',
    freeExpRes.status === 200 && freeExpData.expense?.pocket_id === null && freeExpData.expense?.label === 'Pharmacie',
    JSON.stringify(freeExpData)
  );

  // ----------------------------------------------------
  // SYNTHÈSE
  // ----------------------------------------------------
  console.log('\n====================================================');
  console.log(`📊 RÉSULTAT : ${passed} TESTS RÉUSSIS, ${failed} ÉCHECS`);
  console.log('====================================================\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTestSuite().catch(err => {
  console.error('Erreur critique pendant la suite de tests:', err);
  process.exit(1);
});
