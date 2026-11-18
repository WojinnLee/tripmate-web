import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { Browser, sleep } from "../.agents/skills/design-taste-frontend/scripts/lib/cdp.mjs";

export async function runPaymentBrowser({ db, base, users, newBooking, check }) {
  const browser = await Browser.launch();
  await mkdir(".local/payment-flow", { recursive: true });
  try {
    for (const [width, height] of [[1440,900],[768,1024],[390,844]]) {
      const booking = await newBooking();
      const page = await browser.newPage({ width, height });
      const until = async (fn, label) => {
        for (let n=0;n<120;n++) { if (await page.eval(fn)) return; await sleep(100); }
        await page.screenshot({path:`.local/payment-flow/failure-${width}.jpg`,fullPage:true});
        throw new Error("Payment browser timeout: " + label);
      };
      const click = async text => {
        await page.eval(text => {
          const b=[...document.querySelectorAll('main button, main a')].find(e=>e.textContent.trim()===text&&!e.disabled);
          if (!b) throw Error("Missing action "+text);
          b.click();
        },text);
        await sleep(120);
      };
      const login = async () => {
        await click("Đăng nhập / Đăng ký");
        await until(()=>!!document.querySelector('dialog[open] [name=email]'),"login");
        const fill = async (name,value)=>page.eval(({name,value})=>{
          const e=document.querySelector(`dialog[open] [name="${name}"]`);
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,value);
          e.dispatchEvent(new Event("input",{bubbles:true}));
        },{name,value});
        await fill("email",users[0].email);
        await page.eval(()=>document.querySelector('dialog[open] .auth-email-action').click());
        await until(()=>!!document.querySelector('dialog[open] [name=password]'),"password");
        await fill("password",users[0].password);
        await page.eval(()=>document.querySelector('dialog[open] .auth-email-action').click());
        await until(()=>!document.querySelector('dialog[open]'),"logged in");
      };
      await page.goto(`${base}/bookings/${booking.id}/payment?success=true&status=paid`);
      await until(()=>!!document.querySelector('.payment-methods') || [...document.querySelectorAll('main button')].some(b=>b.textContent==='Đăng nhập / Đăng ký'),"checkout authentication");
      if (!await page.eval(()=>!!document.querySelector('.payment-methods'))) await login();
      await until(()=>!!document.querySelector('.payment-methods'),"checkout methods");
      await check(`${width}: checkout login resumes exact booking with normal payment wording`,async()=>{
        assert.ok(await page.eval(()=>document.querySelector('main').textContent.includes('Thanh toán trực tuyến')));
        assert.ok(await page.eval(()=>!/(mô phỏng|đồ án|thanh toán thử|không trừ tiền thật|webhook|fixture|provider|demo)/i.test(document.querySelector('main').textContent)));
      });
      await page.screenshot({path:`.local/payment-flow/checkout-${width}.jpg`,fullPage:true});
      await click("Thanh toán");
      await until(()=>location.pathname.startsWith('/payments/')&&[...document.querySelectorAll('main button')].some(e=>e.textContent==='Xác nhận thanh toán'),"confirmation");
      const attemptId=await page.eval(()=>location.pathname.split('/').pop());
      await page.screenshot({path:`.local/payment-flow/confirmation-${width}.jpg`,fullPage:true});
      await click("Xác nhận thanh toán");
      await until(()=>!!document.querySelector('.payment-receipt'),"receipt");
      await check(`${width}: successful result contains receipt and server transaction reference`,async()=>{
        assert.ok(await page.eval(()=>document.querySelector('.payment-receipt').textContent.includes('234.567,89 VND')));
        assert.ok(await page.eval(()=>document.querySelector('.payment-receipt').textContent.includes('TP-')));
        assert.ok(await page.eval(()=>!document.querySelector('[name=cardNumber], [name=cvv], [name=otp]')));
      });
      const countBefore=Number((await db.query('SELECT COUNT(*) n FROM payment_attempts WHERE payment_id=(SELECT id FROM payments WHERE booking_id=?)',[booking.id]))[0].n);
      await page.goto(`${base}/payments/${attemptId}?status=failed`);
      await until(()=>!!document.querySelector('.payment-receipt'),"refreshed receipt");
      await check(`${width}: refresh and tampered URL preserve one settled payment`,async()=>{
        assert.equal(Number((await db.query('SELECT COUNT(*) n FROM payment_attempts WHERE payment_id=(SELECT id FROM payments WHERE booking_id=?)',[booking.id]))[0].n),countBefore);
        assert.ok(await page.eval(()=>!([...document.querySelectorAll('main button')].some(e=>e.textContent==='Xác nhận thanh toán'))));
        assert.ok(await page.eval(()=>document.documentElement.scrollWidth<=innerWidth));
      });
      await page.screenshot({path:`.local/payment-flow/receipt-${width}.jpg`,fullPage:true});
      await page.goto(`${base}/bookings/${booking.id}`);
      await until(()=>!!document.querySelector('.booking-code'),"booking detail");
      await click("Hủy đơn đặt dịch vụ");
      await until(()=>!!document.querySelector('.booking-cancel-dialog[open]'),"cancel modal");
      await check(`${width}: cancellation previews full refund before confirmation`,async()=>{
        assert.ok(await page.eval(()=>document.querySelector('.booking-cancel-dialog').textContent.includes('234.567,89 VND')));
      });
      await click("Xác nhận hủy đơn");
      await until(()=>!!document.querySelector('.status-cancelled'),"cancelled");
      await page.goto(`${base}/bookings/${booking.id}/payment`);
      await until(()=>!!document.querySelector('.payment-refund'),"refund status");
      await db.query("UPDATE payment_provider_sessions s JOIN payment_refunds r ON r.id=s.operation_id JOIN payments p ON p.id=r.payment_id SET s.scenario='SUCCESS',s.polls_remaining=0 WHERE p.booking_id=?",[booking.id]);
      if (await page.eval(()=>[...document.querySelectorAll('main button')].some(b=>b.textContent==='Thử lại hoàn tiền'))) await click("Thử lại hoàn tiền");
      await until(()=>document.querySelector('.payment-refund')?.textContent.includes('Đã hoàn tiền'),"refund receipt");
      await check(`${width}: cancelled booking stays cancelled after safe refund retry`,async()=>{
        const rows=await db.query('SELECT b.status,p.status payment_status FROM bookings b JOIN payments p ON p.booking_id=b.id WHERE b.id=?',[booking.id]);
        assert.equal(rows[0].status,'CANCELLED');assert.equal(rows[0].payment_status,'REFUNDED');
        assert.ok(await page.eval(()=>document.documentElement.scrollWidth<=innerWidth));
        assert.deepEqual(page.consoleErrors,[]);
      });
      await page.screenshot({path:`.local/payment-flow/refund-${width}.jpg`,fullPage:true});
      // A terminal cancelled session has a normal result page and no capture button.
      if(width===1440){
        const next=await newBooking();
        await page.goto(`${base}/bookings/${next.id}/payment`);
        await until(()=>!!document.querySelector('.payment-methods'),"new checkout");await click('Thanh toán');
        await until(()=>[...document.querySelectorAll('main button')].some(b=>b.textContent==='Hủy giao dịch'),"cancel session");await click('Hủy giao dịch');
        await until(()=>document.querySelector('main h1')?.textContent==='Giao dịch đã hủy',"cancel result");
        await check('browser payment cancellation does not cancel booking',async()=>assert.equal((await db.query('SELECT status FROM bookings WHERE id=?',[next.id]))[0].status,'PENDING'));
      }
      await page.close();
    }
  } finally { await browser.close(); }
}
