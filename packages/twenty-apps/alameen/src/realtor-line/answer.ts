// The Arabic WhatsApp reply to one tool's result (B18, #90). Pure. Plain text: WhatsApp shows *, _ and ~ as
// formatting, so names go in as they are, with nothing around them.
import { TYPE_LABEL, type ToolResult } from 'src/realtor-line/tools';
import { dayLabel } from 'src/trust/badge';

export const HELP = [
  'اسألني عن:',
  '• عروض: "عندنا شقة ٣ أوض تحت ٢ مليون؟"',
  '• طلبات: "فيه طلبات على شقق في وسط البلد؟"',
  '• سعر: "سعر المتر في شارع الجيش؟"',
  '• عروضك: "إيه أخبار عروضي؟"',
].join('\n');

export const money = (value: number | null) => {
  if (value === null) return 'من غير سعر';
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))} مليون`;
  if (value >= 1_000) return `${Math.round(value / 1_000)} ألف`;
  return `${value} ج`;
};

const more = (total: number, shown: number) => (total > shown ? `\n(وفيه ${total - shown} كمان)` : '');

export const answerText = (result: ToolResult | null): string => {
  if (!result) return HELP;
  switch (result.tool) {
    case 'searchListings': {
      if (!result.rows.length) return 'مفيش عروض متاحة بالمواصفات دي دلوقتي.';
      const lines = result.rows.map((card) =>
        [
          `• ${card.name}: ${money(card.price)}${card.rooms ? `، ${card.rooms} أوض` : ''}`,
          card.trusted ? `  ✓ موثّق، اتأكد ${dayLabel(card.trusted.confirmedAt)}` : null,
          card.owner ? `  المالك: ${card.owner.name}${card.owner.phone ? ` ${card.owner.phone}` : ''}` : null,
          card.link ? `  ${card.link}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      );
      return `لقيت ${result.total} عرض:\n${lines.join('\n')}${more(result.total, result.rows.length)}`;
    }
    case 'searchWishes': {
      if (!result.rows.length) return 'مفيش طلبات شغالة بالمواصفات دي دلوقتي.';
      const lines = result.rows.map((wish) => {
        const types = wish.propertyTypes.map((type) => TYPE_LABEL.get(type) ?? type).join(' أو ') || 'أي نوع';
        const areas = wish.areas.length ? ` في ${wish.areas.join(' أو ')}` : '';
        const budget = wish.budgetMax !== null ? ` لحد ${money(wish.budgetMax)}` : '';
        return `• ${wish.dealType === 'RENT' ? 'إيجار' : 'شراء'} ${types}${areas}${budget}`;
      });
      return `فيه ${result.total} طلب شغال:\n${lines.join('\n')}${more(result.total, result.rows.length)}`;
    }
    case 'priceCheck': {
      const [price] = result.rows;
      if (!price || price.basis === 'none' || price.perM2Mid === null) return 'مفيش داتا كفاية عن سعر المتر هنا.';
      if (price.basis === 'area') return `مفيش عروض كفاية في الشارع. متوسط سعر المتر في المنطقة حوالي ${money(price.perM2Mid)} (تقريبي).`;
      const confidence = { low: 'ضعيفة', medium: 'متوسطة', high: 'عالية' }[price.confidence];
      return `سعر المتر في الشارع من ${money(price.perM2Low)} لـ ${money(price.perM2High)}، والوسط ${money(price.perM2Mid)}. من ${price.samples} عرض، الثقة ${confidence}.`;
    }
    case 'myListings': {
      if (!result.rows.length) return 'مفيش عروض متسجلة إنك جبتها.';
      const lines = result.rows.map((listing) =>
        [
          `• ${listing.name}: ${listing.status}، بقاله ${listing.daysOnMarket} يوم، اتفتح ${listing.views} مرة، ${listing.viewings} معاينة، ${listing.questions} سؤال`,
          listing.link ? `  ${listing.link}` : null,
        ]
          .filter(Boolean)
          .join('\n'),
      );
      return `عروضك (${result.total}):\n${lines.join('\n')}${more(result.total, result.rows.length)}`;
    }
  }
};
