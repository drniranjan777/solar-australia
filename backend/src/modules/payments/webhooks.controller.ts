import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common';
import { ApiExcludeEndpoint, ApiHeader, ApiOkResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth/decorators';
import { config } from '../../config/env';
import { CheckoutService } from './checkout.service';
import { SandboxOutcomeDto } from './dto/payments.dto';
import { WebhookReceiptResponse } from './dto/payments.response';
import { aud } from './payment-labels';
import { WebhookService } from './webhook.service';

/**
 * Provider webhooks (BRD p12). Public: authenticity comes from the provider signature over the raw body,
 * never from a session. Every delivery is stored before it is acknowledged.
 */
@ApiTags('Payments')
@Controller('webhooks/payment')
export class PaymentWebhooksController {
  constructor(
    private readonly webhooks: WebhookService,
    private readonly checkout: CheckoutService,
  ) {}

  @Post()
  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @ApiOperation({ summary: 'Payment provider webhook (signature verified over the raw body; idempotent by provider event id)' })
  @ApiHeader({ name: 'Stripe-Signature', required: false, description: 'Stripe adapter' })
  @ApiHeader({ name: 'Solara-Sandbox-Signature', required: false, description: 'Sandbox simulator ("t=<unix>,v1=<hex HMAC-SHA256>")' })
  @ApiOkResponse({ type: WebhookReceiptResponse })
  @ApiUnauthorizedResponse({ description: 'WEBHOOK_SIGNATURE_INVALID (stored as rejected and audited)' })
  async receive(@Req() req: RawBodyRequest<Request>, @Headers() headers: Record<string, string | string[] | undefined>): Promise<WebhookReceiptResponse> {
    const receipt = await this.webhooks.receive(req.rawBody, headers);
    return { received: true, status: receipt.status };
  }

  /** Sandbox simulator hosted page (no card data is collected: the buttons choose the outcome). */
  @Get('sandbox/checkout/:sessionId')
  @Public()
  @ApiExcludeEndpoint()
  async sandboxPage(
    @Param('sessionId') sessionId: string,
    @Query('success') success: string | undefined,
    @Query('cancel') cancel: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const session = await this.checkout.sandboxSession(sessionId);
    if (!session) {
      this.html(res, 404, 'Checkout not found', '<p>This sandbox checkout session does not exist or has closed.</p>');
      return;
    }
    if (session.status !== 'pending') {
      this.html(res, 200, 'Checkout closed', `<p>${esc(session.reference)} is no longer waiting for payment.</p>${this.returnLink(success ?? cancel)}`);
      return;
    }
    const qs = new URLSearchParams();
    if (success) qs.set('success', success);
    if (cancel) qs.set('cancel', cancel);
    const action = `${esc(sessionId)}${qs.toString() ? `?${esc(qs.toString())}` : ''}`;
    this.html(
      res,
      200,
      'Sandbox checkout',
      `<p class="tag">Sandbox — no real money moves</p>
      <dl><dt>Payee</dt><dd>Solara STC platform</dd><dt>For</dt><dd>${esc(session.companyName)}</dd><dt>Reference</dt><dd>${esc(session.reference)}</dd><dt>Amount</dt><dd><strong>${esc(aud(session.amountCents))}</strong> AUD</dd></dl>
      <form method="post" action="${action}">
        <button name="outcome" value="pay" class="primary">Pay ${esc(aud(session.amountCents))}</button>
        <button name="outcome" value="decline">Simulate declined card</button>
        <button name="outcome" value="cancel">Cancel</button>
      </form>`,
    );
  }

  @Post('sandbox/checkout/:sessionId')
  @Public()
  @HttpCode(200)
  @ApiExcludeEndpoint()
  async sandboxComplete(
    @Param('sessionId') sessionId: string,
    @Body() dto: SandboxOutcomeDto,
    @Query('success') success: string | undefined,
    @Query('cancel') cancel: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const session = await this.checkout.sandboxSession(sessionId);
    if (!session || session.status !== 'pending') {
      this.html(res, 404, 'Checkout closed', '<p>This sandbox checkout session does not exist or has closed.</p>');
      return;
    }
    const { status } = await this.webhooks.completeSandboxCheckout(sessionId, dto.outcome);
    const title = dto.outcome === 'pay' ? 'Payment sent' : dto.outcome === 'decline' ? 'Card declined' : 'Checkout cancelled';
    const body =
      dto.outcome === 'pay'
        ? `<p>The signed provider event was ${status === 'processed' ? 'verified and applied' : `recorded (${esc(status)})`}. Solara marks ${esc(session.reference)} paid only from that verified event.</p>`
        : `<p>${esc(session.reference)} was not paid. You can return and try again.</p>`;
    this.html(res, 200, title, `${body}${this.returnLink(dto.outcome === 'pay' ? success : cancel)}`);
  }

  /** Return link only to the Solara web apps (never an open redirect). */
  private returnLink(url: string | undefined): string {
    if (!url) return '';
    try {
      const target = new URL(url);
      const allowed = [config().COMPANY_ADMIN_URL, config().SUPER_ADMIN_URL].map((u) => new URL(u).origin);
      if (!allowed.includes(target.origin)) return '';
      return `<p><a class="button primary" href="${esc(target.toString())}">Return to Solara</a></p>`;
    } catch {
      return '';
    }
  }

  private html(res: Response, status: number, title: string, body: string): void {
    res
      .status(status)
      .type('html')
      .setHeader('Cache-Control', 'no-store')
      .send(
        `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — Solara sandbox</title>
<style>body{font-family:system-ui,sans-serif;background:#f6f7f9;color:#14213d;margin:0;padding:48px 16px}main{max-width:440px;margin:0 auto;background:#fff;border:1px solid #e3e6ec;border-radius:12px;padding:28px}
h1{font-size:20px;margin:0 0 12px}.tag{display:inline-block;background:#fff4d6;color:#7a5200;border-radius:999px;padding:4px 10px;font-size:13px}dl{display:grid;grid-template-columns:auto 1fr;gap:8px 16px;margin:20px 0}dt{color:#5b6475}dd{margin:0}
form{display:flex;flex-direction:column;gap:10px}button,.button{font:inherit;padding:10px 14px;border-radius:8px;border:1px solid #c9ced8;background:#fff;cursor:pointer;text-align:center;text-decoration:none;color:inherit;display:inline-block}.primary{background:#14213d;color:#fff;border-color:#14213d}</style></head>
<body><main><h1>${esc(title)}</h1>${body}</main></body></html>`,
      );
  }
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
