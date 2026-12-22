import { Module, OnModuleInit } from '@nestjs/common';
import { StepUpService } from '../../common/auth/step-up';
import { config } from '../../config/env';
import { MESSAGE_SEND_TOPIC } from '../../core/notifications/notifier.service';
import { OutboxService } from '../../core/outbox/outbox.service';
import { MAIL_TRANSPORT, PUSH_TRANSPORT, SMS_TRANSPORT } from './drivers/driver.types';
import { createMailDriver } from './drivers/mail.drivers';
import { createPushDriver } from './drivers/push.drivers';
import { createSmsDriver } from './drivers/sms.drivers';
import { MessageReceiptsService } from './message-receipts.service';
import { MessageWebhooksController } from './message-webhooks.controller';
import { MessageDeliveryService, type MessageSendPayload } from './message-delivery.service';
import { CommunicationSettingsService } from './platform/communication-settings.service';
import { CommunicationsController, NotificationMessagesController } from './platform/communications.controller';
import { MessageLogService } from './platform/message-log.service';
import { TemplatesService } from './platform/templates.service';

/**
 * communications feature module (docs/MODULES.md row 9): delivers queued email, SMS and push messages
 * (outbox topic "message.send") through the drivers selected by MAIL_DRIVER, SMS_DRIVER and
 * PUSH_DRIVER, keeps the redacted message delivery log, and serves the Super Admin API for S17
 * (provider settings, test send, delivery rules), S17-A (templates) and the UI-11 message log.
 */
@Module({
  controllers: [CommunicationsController, NotificationMessagesController, MessageWebhooksController],
  providers: [
    MessageReceiptsService,
    { provide: MAIL_TRANSPORT, useFactory: () => createMailDriver(config()) },
    { provide: SMS_TRANSPORT, useFactory: () => createSmsDriver(config()) },
    { provide: PUSH_TRANSPORT, useFactory: () => createPushDriver(config()) },
    MessageDeliveryService,
    // Provided here too so the module also boots without AuthModule (its e2e suite); stateless.
    StepUpService,
    CommunicationSettingsService,
    TemplatesService,
    MessageLogService,
  ],
  exports: [MessageDeliveryService, MAIL_TRANSPORT, SMS_TRANSPORT, PUSH_TRANSPORT],
})
export class CommunicationsModule implements OnModuleInit {
  constructor(
    private readonly outbox: OutboxService,
    private readonly deliveries: MessageDeliveryService,
  ) {}

  onModuleInit(): void {
    this.outbox.register<MessageSendPayload>(MESSAGE_SEND_TOPIC, (event) => this.deliveries.handle(event));
  }
}
