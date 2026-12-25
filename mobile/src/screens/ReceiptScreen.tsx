import React, { useState } from 'react';
import { View, Text, Image, Share } from 'react-native';
import { useRoute, RouteProp } from '@react-navigation/native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { useApp } from '../context/AppContext';
import { RootStackParamList } from '../navigation/AppNavigator';
import { colors } from '../theme';
import { Screen, Card, Row, Divider, Button, Empty, PageHeader, SearchBar } from '../ui';
import { formatCurrency, formatDateTime, formatDate } from '../lib/format';

import { useT } from '../lib/i18n';
export default function ReceiptScreen() {
  
  const t = useT();const route = useRoute<RouteProp<RootStackParamList, 'Receipt'>>();
  const { data, getBranch, getProduct, getUser, user, catchErr } = useApp();
  const s = data.settings;
  const sale = data.sales.find((x) => x.id === route.params.id);
  const [busyPdf, setBusyPdf] = useState(false);
  const [search, setSearch] = useState('');

  if (!sale) return <Screen><Empty text="Sale not found" icon="receipt-outline" /></Screen>;
  const q = search.trim().toLowerCase();
  const items = sale.items.filter((it) => !q || `${getProduct(it.productId)?.name || ''} ${it.quantity} ${formatCurrency(it.unitPrice, s)}`.toLowerCase().includes(q));

  const buildHtml = () => {
    const logo = s.logoUrl
      ? `<div style="text-align:center;margin-bottom:12px;"><img src="${s.logoUrl}" style="height:64px;object-fit:contain;" /></div>`
      : '';
    const itemsHtml = sale.items.map((it) => {
      const p = getProduct(it.productId);
      const name = (p?.name || it.productId).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      return `
        <tr>
          <td style="padding:6px 0;font-size:13px;color:#0f172a;">${name}<br/><span style="font-size:11px;color:#64748b;">${it.quantity} x ${formatCurrency(it.unitPrice, s)}</span></td>
          <td style="padding:6px 0;text-align:right;font-size:13px;font-weight:600;color:#0f172a;">${formatCurrency(it.total, s)}</td>
        </tr>`;
    }).join('');
    const balanceRow = sale.balance < 0
      ? `<tr><td style="padding:4px 0;color:#dc2626;">Balance due</td><td style="padding:4px 0;text-align:right;color:#dc2626;font-weight:700;">${formatCurrency(-sale.balance, s)}</td></tr>`
      : sale.balance > 0
        ? `<tr><td style="padding:4px 0;color:#059669;">Change</td><td style="padding:4px 0;text-align:right;color:#059669;font-weight:700;">${formatCurrency(sale.balance, s)}</td></tr>`
        : '';
    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      body { font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; color: #0f172a; margin: 0; padding: 24px; font-size: 13px; }
      .center { text-align: center; }
      .muted { color: #64748b; }
      h1 { font-size: 18px; margin: 4px 0; color: #059669; }
      table { width: 100%; border-collapse: collapse; margin: 12px 0; }
      .rule { border-top: 1px dashed #cbd5e1; margin: 10px 0; }
      th { text-align: left; color: #64748b; font-size: 11px; padding: 4px 0; }
      td { vertical-align: top; }
      .total { font-size: 16px; font-weight: 700; }
      .total-val { color: #059669; }
      .row { display: flex; justify-content: space-between; padding: 2px 0; }
      .footer { text-align: center; color: #94a3b8; font-size: 11px; margin-top: 16px; }
    </style>
  </head>
  <body>
    ${logo}
    <div class="center">
      <h1>${s.businessName}</h1>
      ${s.businessAddress ? `<div class="muted">${s.businessAddress}</div>` : ''}
      <div class="muted">${s.businessPhone}${s.businessEmail ? ` &middot; ${s.businessEmail}` : ''}</div>
    </div>
    <div class="rule"></div>
    <div class="row"><span class="muted">Invoice</span><strong>${sale.invoiceNumber}</strong></div>
    <div class="row"><span class="muted">Date</span><span>${formatDateTime(sale.createdAt)}</span></div>
    <div class="row"><span class="muted">Branch</span><span>${getBranch(sale.branchId)?.name || '—'}</span></div>
    <div class="row"><span class="muted">Cashier</span><span>${getUser(sale.userId)?.firstName || user?.firstName || '—'}</span></div>
    ${sale.paymentMethod === 'credit' ? `<div class="row"><span class="muted">Customer</span><span>Credit sale</span></div>` : ''}
    <div class="rule"></div>
    <table>
      <thead><tr><th>Item</th><th style="text-align:right;">Amount</th></tr></thead>
      <tbody>${itemsHtml}</tbody>
    </table>
    <div class="rule"></div>
    <div class="row"><span class="muted">Subtotal</span><span>${formatCurrency(sale.subtotal, s)}</span></div>
    <div class="row"><span class="muted">Discount</span><span>- ${formatCurrency(sale.totalDiscount, s)}</span></div>
    <div class="row"><span class="muted">VAT</span><span>${formatCurrency(sale.totalVat, s)}</span></div>
    <div class="row total"><span>Total</span><span class="total-val">${formatCurrency(sale.totalAmount, s)}</span></div>
    <div class="row"><span class="muted">Paid (${sale.paymentMethod})</span><span>${formatCurrency(sale.amountPaid, s)}</span></div>
    ${balanceRow}
    <div class="rule"></div>
    ${s.receiptFooter ? `<div class="footer">${s.receiptFooter}</div>` : ''}
    <div class="footer">Generated ${formatDate(new Date().toISOString())} by Metro Care POS</div>
  </body>
</html>`;
  };

  const exportPdf = async () => {
    if (busyPdf) return;
    setBusyPdf(true);
    try {
      const { base64 } = await Print.printToFileAsync({ html: buildHtml(), base64: true });
      if (!base64) throw new Error('PDF encoding failed');
      if (await Sharing.isAvailableAsync()) {
        const dest = FileSystem.cacheDirectory + `receipt-${sale.invoiceNumber}.pdf`;
        await FileSystem.writeAsStringAsync(dest, base64, { encoding: FileSystem.EncodingType.Base64 });
        await Sharing.shareAsync(dest, { mimeType: 'application/pdf', dialogTitle: `Receipt ${sale.invoiceNumber}`, UTI: 'com.adobe.pdf' });
      } else {
        await Print.printAsync({ html: buildHtml() });
      }
    } catch (e) {
      catchErr(e, 'Could not prepare PDF receipt');
    } finally {
      setBusyPdf(false);
    }
  };

  const shareText = async () => {
    const lines = [
      s.businessName, s.businessAddress, `${s.businessPhone} ${s.businessEmail}`,
      '--------------------------------',
      `Invoice: ${sale.invoiceNumber}`,
      `Date: ${formatDateTime(sale.createdAt)}`,
      `Branch: ${getBranch(sale.branchId)?.name || '—'}`,
      '--------------------------------',
      ...sale.items.map((i) => {
        const p = getProduct(i.productId);
        return `${p?.name || i.productId}  ${i.quantity} x ${formatCurrency(i.unitPrice, s)}  ${formatCurrency(i.total, s)}`;
      }),
      '--------------------------------',
      `Subtotal: ${formatCurrency(sale.subtotal, s)}`,
      `Discount: ${formatCurrency(sale.totalDiscount, s)}`,
      `VAT: ${formatCurrency(sale.totalVat, s)}`,
      `TOTAL: ${formatCurrency(sale.totalAmount, s)}`,
      `Paid: ${formatCurrency(sale.amountPaid, s)}`,
      `Balance: ${formatCurrency(sale.balance, s)}`,
      s.receiptFooter,
    ];
    try { await Share.share({ message: lines.join('\n'), title: 'Receipt' }); }
    catch (e) { catchErr(e, 'Share failed'); }
  };

  return (
    <Screen>
      <PageHeader title={`Receipt ${sale.invoiceNumber}`} subtitle={`${getBranch(sale.branchId)?.name || '-'} · ${formatDateTime(sale.createdAt)}`} />
      <SearchBar value={search} onChange={setSearch} placeholder="Search items on this receipt..." />
      <Card>
        <View style={{ alignItems: 'center', marginBottom: 8 }}>
          {s.logoUrl ? (
            <Image source={{ uri: s.logoUrl }} style={{ width: 56, height: 56, borderRadius: 12 }} resizeMode="contain" />
          ) : null}
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{s.businessName}</Text>
          {s.businessAddress ? <Text style={{ color: colors.sub, textAlign: 'center' }}>{s.businessAddress}</Text> : null}
          <Text style={{ color: colors.sub, fontSize: 12 }}>
            {s.businessPhone} {s.businessEmail ? `· ${s.businessEmail}` : ''}
          </Text>
        </View>
        <Divider />
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ color: colors.sub }}>Invoice</Text>
          <Text style={{ fontWeight: '800', color: colors.text }}>{sale.invoiceNumber}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ color: colors.sub }}>Date</Text>
          <Text style={{ color: colors.text }}>{formatDateTime(sale.createdAt)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ color: colors.sub }}>Branch</Text>
          <Text style={{ color: colors.text }}>{getBranch(sale.branchId)?.name || '—'}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ color: colors.sub }}>Cashier</Text>
          <Text style={{ color: colors.text }}>{getUser(sale.userId)?.firstName || user?.firstName || '—'}</Text>
        </Row>
        <Divider />
        {items.length === 0 ? <Text style={{ color: colors.sub, marginVertical: 6 }}>No items match your search.</Text> : null}
        {items.map((it) => (
          <Row key={it.id} style={{ justifyContent: 'space-between', marginVertical: 3 }}>
            <Text style={{ flex: 1, color: colors.text }}>
              {getProduct(it.productId)?.name || it.productId}
              {'\n'}<Text style={{ color: colors.sub, fontSize: 11 }}>{it.quantity} × {formatCurrency(it.unitPrice, s)}</Text>
            </Text>
            <Text style={{ fontWeight: '600', color: colors.text }}>{formatCurrency(it.total, s)}</Text>
          </Row>
        ))}
        <Divider />
        <Row style={{ justifyContent: 'space-between', marginVertical: 2 }}>
          <Text style={{ color: colors.sub }}>Subtotal</Text><Text>{formatCurrency(sale.subtotal, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginVertical: 2 }}>
          <Text style={{ color: colors.sub }}>Discount</Text><Text>- {formatCurrency(sale.totalDiscount, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginVertical: 2 }}>
          <Text style={{ color: colors.sub }}>VAT</Text><Text>{formatCurrency(sale.totalVat, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginVertical: 4 }}>
          <Text style={{ fontWeight: '800', color: colors.text }}>TOTAL</Text>
          <Text style={{ fontWeight: '800', color: colors.primary }}>{formatCurrency(sale.totalAmount, s)}</Text>
        </Row>
        <Row style={{ justifyContent: 'space-between', marginVertical: 2 }}>
          <Text style={{ color: colors.sub }}>Paid ({sale.paymentMethod})</Text><Text>{formatCurrency(sale.amountPaid, s)}</Text>
        </Row>
        {sale.balance < 0 ? (
          <Row style={{ justifyContent: 'space-between', marginVertical: 2 }}>
            <Text style={{ color: colors.danger }}>Balance due</Text>
            <Text style={{ color: colors.danger, fontWeight: '700' }}>{formatCurrency(-sale.balance, s)}</Text>
          </Row>
        ) : sale.balance > 0 ? (
          <Row style={{ justifyContent: 'space-between', marginVertical: 2 }}>
            <Text style={{ color: colors.primary }}>Change</Text>
            <Text style={{ color: colors.primary, fontWeight: '700' }}>{formatCurrency(sale.balance, s)}</Text>
          </Row>
        ) : null}
        {s.receiptFooter ? (
          <>
            <Divider />
            <Text style={{ color: colors.sub, textAlign: 'center', fontSize: 12 }}>{s.receiptFooter}</Text>
          </>
        ) : null}
      </Card>
      <Button label={busyPdf ? 'Preparing PDF…' : 'Share PDF receipt'} icon="document-text-outline" onPress={exportPdf} loading={busyPdf} />
      <Button label="Print / preview" variant="outline" icon="print-outline" onPress={() => Print.printAsync({ html: buildHtml() }).catch((e) => catchErr(e, 'Print failed'))} />
      <Button label="Share as text" variant="subtle" icon="chatbox-outline" onPress={shareText} />
    </Screen>
  );
}