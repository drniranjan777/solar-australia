import { Module } from '@nestjs/common';
import { FieldNotificationsController, NotificationsController, PlatformNotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

/**
 * notifications feature module (see docs/MODULES.md): the personal inboxes behind the header bells —
 * /platform/notifications (UI-11), /notifications (C29) and /field/notifications (M23). Items are
 * created by NotifierService.notify() in the core module.
 */
@Module({
  controllers: [PlatformNotificationsController, NotificationsController, FieldNotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
