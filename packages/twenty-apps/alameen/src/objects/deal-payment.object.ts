import { defineObject, FieldType, OnDeleteAction, RelationType } from 'twenty-sdk/define';

import { arabicDefaultFields, egp, options } from 'src/fields';
import { DEAL, DEAL_PAYMENT } from 'src/ids';

const F = DEAL_PAYMENT.field;

// Money paid on a Deal, one row per payment; proof goes on the Files tab. `purpose` has no default on purpose:
// a default would let a wrong side through silently, while an empty one is a visible "not counted yet" row
// (view الدفعات الناقصة). The deal-money job counts live rows only, so trashing a payment takes it off its deal.
export default defineObject({
  universalIdentifier: DEAL_PAYMENT.object,
  nameSingular: 'dealPayment',
  namePlural: 'dealPayments',
  labelSingular: 'دفعة',
  labelPlural: 'الدفعات',
  description: 'فلوس اتدفعت على صفقة: عمولة من المشتري أو البايع، أو عربون',
  icon: 'IconCash',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      name: 'name',
      type: FieldType.TEXT,
      label: 'الدفعة',
      description: 'اسم الدفعة. مثال: عمولة المشتري ← صفقة شقة شارع الجيش',
      icon: 'IconAbc',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.deal,
      name: 'deal',
      type: FieldType.RELATION,
      label: 'الصفقة',
      description: 'الصفقة اللي الدفعة دي عليها. مثال: صفقة شقة شارع الجيش ١٢٠ م',
      icon: 'IconHomeDollar',
      relationTargetObjectMetadataUniversalIdentifier: DEAL.object,
      relationTargetFieldMetadataUniversalIdentifier: DEAL.field.payments,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'dealId',
      },
    },
    {
      universalIdentifier: F.purpose,
      name: 'purpose',
      type: FieldType.SELECT,
      label: 'دفعة إيه',
      description: 'دفعة إيه (فاضية يعني مش محسوبة لسه). مثال: عمولة من المشتري',
      icon: 'IconReceipt',
      isNullable: true,
      defaultValue: null,
      options: options(F.purpose, [
        ['BUYER_COMMISSION', 'عمولة من المشتري', 'blue'],
        ['SELLER_COMMISSION', 'عمولة من البايع', 'green'],
        ['DEPOSIT', 'عربون', 'orange'],
        // Money going out, not in (#73): never counts as commission collected.
        ['PARTNER_PAYOUT', 'دفعنا للشريك', 'purple'],
      ]),
    },
    {
      ...egp,
      universalIdentifier: F.amount,
      name: 'amount',
      label: 'المبلغ',
      description: 'المبلغ اللي اتدفع. مثال: ٥٠٬٠٠٠ جنيه',
      icon: 'IconCash',
    },
    {
      universalIdentifier: F.paidAt,
      name: 'paidAt',
      type: FieldType.DATE_TIME,
      label: 'اتدفعت يوم',
      description: 'اليوم اللي الفلوس اتدفعت فيه. مثال: ١٥ ديسمبر',
      icon: 'IconCalendarDollar',
      isNullable: false,
      defaultValue: 'now',
    },
    {
      universalIdentifier: F.method,
      name: 'method',
      type: FieldType.SELECT,
      label: 'اتدفعت إزاي',
      description: 'اتدفعت إزاي. مثال: إنستاباي',
      icon: 'IconCreditCard',
      isNullable: true,
      defaultValue: null,
      options: options(F.method, [
        ['CASH', 'كاش', 'green'],
        ['INSTAPAY', 'إنستاباي', 'purple'],
        ['WALLET', 'محفظة', 'orange'],
        ['BANK', 'تحويل بنكي', 'blue'],
        ['CHEQUE', 'شيك', 'gray'],
      ]),
    },
    {
      universalIdentifier: F.notes,
      name: 'notes',
      type: FieldType.TEXT,
      label: 'ملاحظات',
      description: 'أي حاجة تتفكر عن الدفعة. مثال: دفع نص العمولة والباقي الأسبوع الجاي',
      icon: 'IconNotes',
      isNullable: true,
      defaultValue: null,
    },
    {
      universalIdentifier: F.receiptHistory,
      name: 'receiptHistory',
      type: FieldType.TEXT,
      label: 'سجل تصحيح الدفعة',
      description: 'سجل آلي للتصحيح والإلغاء. مثال: تصحيح مبلغ الدفعة من ١٠٬٠٠٠ إلى ٨٬٠٠٠ جنيه',
      icon: 'IconHistory',
      isNullable: true,
      defaultValue: null,
    },
    ...arabicDefaultFields(F),
  ],
});
