import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { LDMask } from '@launchdarkly/session-replay-react-native';

// Hypothetical card data. Every value is PII and wrapped in <LDMask> so it is
// masked in replays even though the example runs with `maskLabels: false`.
// Field names are left visible so a replay shows exactly which labels got masked.
const CARD = {
  holder: 'Jane A. Cardholder',
  number: '4111 1111 1111 1111',
  expiry: '09/29',
  cvv: '123',
  billingAddress: '742 Evergreen Terrace, Springfield, OR 97477',
  email: 'jane.cardholder@example.com',
  phone: '+1 (555) 010-4477',
};

const MERCHANTS = [
  'Coffee Corner',
  'Metro Transit',
  'Book Nook',
  'Green Grocer',
  'City Parking',
  'Pixel Cinema',
  'Fuel Stop',
  'Corner Pharmacy',
];

// Long enough that the screen scrolls, so masking can be checked mid-scroll.
const TRANSACTIONS = Array.from({ length: 40 }, (_, i) => ({
  id: `t${i + 1}`,
  merchant: MERCHANTS[i % MERCHANTS.length]!,
  amount: `$${(((i * 37) % 120) + 2.45).toFixed(2)}`,
  date: i < 30 ? `Nov ${30 - i}` : `Oct ${61 - i}`,
}));

function MaskedText({
  style,
  containerStyle,
  children,
}: {
  style: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  children: string;
}) {
  return (
    <LDMask style={containerStyle}>
      <Text style={style}>{children}</Text>
    </LDMask>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <MaskedText style={styles.detailValue} containerStyle={styles.detailMask}>
        {value}
      </MaskedText>
    </View>
  );
}

export default function CreditCardScreen() {
  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scroll}>
      <View style={styles.card}>
        <Text style={styles.cardBrand}>LD Bank · Platinum</Text>
        <MaskedText style={styles.cardNumber}>{CARD.number}</MaskedText>
        <View style={styles.cardFooter}>
          <View>
            <Text style={styles.cardCaption}>CARDHOLDER</Text>
            <MaskedText style={styles.cardValue}>{CARD.holder}</MaskedText>
          </View>
          <View>
            <Text style={styles.cardCaption}>EXPIRES</Text>
            <MaskedText style={styles.cardValue}>{CARD.expiry}</MaskedText>
          </View>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Card details</Text>
      <View style={styles.section}>
        <DetailRow label="Cardholder" value={CARD.holder} />
        <DetailRow label="Card number" value={CARD.number} />
        <DetailRow label="Expiry" value={CARD.expiry} />
        <DetailRow label="CVV" value={CARD.cvv} />
        <DetailRow label="Billing address" value={CARD.billingAddress} />
        <DetailRow label="Email" value={CARD.email} />
        <DetailRow label="Phone" value={CARD.phone} />
      </View>

      <Text style={styles.sectionTitle}>Recent transactions</Text>
      <View style={styles.section}>
        {TRANSACTIONS.map((t) => (
          <View key={t.id} style={styles.detailRow}>
            <Text style={styles.detailLabel}>
              {t.date} · {t.merchant}
            </Text>
            <MaskedText
              style={styles.detailValue}
              containerStyle={styles.detailMask}
            >
              {t.amount}
            </MaskedText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000',
  },
  scroll: {
    padding: 16,
    paddingBottom: 48,
    gap: 12,
  },
  card: {
    backgroundColor: '#3F51B5',
    borderRadius: 16,
    padding: 20,
    gap: 20,
  },
  cardBrand: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  cardNumber: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '600',
    letterSpacing: 2,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cardCaption: {
    color: '#C5CAE9',
    fontSize: 10,
    fontWeight: '700',
  },
  cardValue: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
  sectionTitle: {
    color: '#fff',
    fontSize: 20,
    fontWeight: 'bold',
    marginTop: 8,
  },
  section: {
    backgroundColor: '#1C1B1F',
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#333',
  },
  detailLabel: {
    color: '#CAC4D0',
    flexShrink: 0,
  },
  detailMask: {
    flexShrink: 1,
  },
  detailValue: {
    color: '#fff',
    fontWeight: '600',
    textAlign: 'right',
  },
});
