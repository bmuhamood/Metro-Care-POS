#!/bin/bash
# Two cashiers sell the last 1 KG at the same instant: exactly one must succeed, stock must end at 0 (never -1).
DB=${DB:-pos_test}
P="psql -X -q -t -A -d $DB -v ON_ERROR_STOP=0"
BIZ=$($P -c "select id from businesses where slug='metro-care-pos'")
BR=$($P -c "select id from branches where tenant_id='$BIZ' order by created_at limit 1")
UID_=$($P -c "select id from auth.users where email=app.login_email('0700000000')")
$P -c "update branch_stock set quantity = 1 where tenant_id='$BIZ' and product_id='rice' and branch_id='$BR'" >/dev/null
sell() { $P -c "set role authenticated; select set_config('request.jwt.claims', '{\"sub\":\"$UID_\",\"role\":\"authenticated\"}', false);
 select 'OK:' || (public.create_sale(jsonb_build_object('tenant_id','$BIZ','branch_id','$BR','client_ref','race-$1',
  'items', jsonb_build_array(jsonb_build_object('product_id','rice','unit_id','k1','qty',1)),
  'payments', jsonb_build_array(jsonb_build_object('method','cash','amount',3500))))->>'invoiceNumber')" 2>&1 | grep -E "OK:|ERROR" | head -1; }
sell A > /tmp/race_a & sell B > /tmp/race_b & wait
RES="$(cat /tmp/race_a /tmp/race_b)"
OKS=$(echo "$RES" | grep -c "OK:")
STOCK=$($P -c "select quantity from branch_stock where tenant_id='$BIZ' and product_id='rice' and branch_id='$BR'")
if [ "$OKS" = "1" ] && [ "$(echo $STOCK | cut -d. -f1)" = "0" ]; then echo "concurrency: two simultaneous sales of the last 1 KG -> exactly one succeeded, stock=$STOCK | t"
else echo "concurrency: FAILED oks=$OKS stock=$STOCK | f"; echo "$RES"; fi
