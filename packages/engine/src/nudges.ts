import { AiNudgeCard, CurrencyCode } from './types';

export class RavNudges {
  /**
   * Génère un conseil économique bienveillant (Nudge Positif)
   */
  public static generateDynamicNudge(params: {
    dailyRav: number;
    spentToday: number;
    currency: CurrencyCode | string;
  }): AiNudgeCard {
    const { dailyRav, spentToday, currency } = params;
    const remaining = dailyRav - spentToday;

    const fmt = (val: number) =>
      currency === 'FCFA' ? Math.round(val).toLocaleString('fr-FR') : val.toFixed(2);

    if (remaining > 15) {
      return {
        id: 'nudge_' + Date.now(),
        level: 4,
        title: 'Opportunité Épargne ✨',
        message: `Superbe allure ! Tu as un reliquat disponible de ${fmt(remaining)} ${currency} aujourd'hui. En le mettant de côté ce soir, tu renforces ton épargne de +${fmt(remaining)} ${currency}.`,
        potentialDailyGain: Number(remaining.toFixed(2)),
        actionLabel: 'Verser en épargne'
      };
    } else if (remaining >= 0) {
      return {
        id: 'nudge_' + Date.now(),
        level: 2,
        title: 'Rythme Parfait 🎯',
        message: `Tu maîtrises parfaitement ton reste à vivre du jour. Aucune pression sur les jours à venir.`,
        potentialDailyGain: 0,
        actionLabel: 'Garder le cap'
      };
    } else {
      const deficit = Math.abs(remaining).toFixed(2);
      return {
        id: 'nudge_' + Date.now(),
        level: 1,
        title: 'Lissage Protecteur 🛡️',
        message: `Dépassement de ${deficit} ${currency} aujourd'hui. Ce surplus a été automatiquement absorbé et lissé sur les jours restants de ton cycle sans toucher à ton épargne sanctuarisée.`,
        potentialDailyGain: 0,
        actionLabel: 'Détails de l\'amortissement'
      };
    }
  }
}
