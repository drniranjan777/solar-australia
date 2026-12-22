import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { PrivacyController } from './privacy.controller';
import { PrivacyService } from './privacy.service';

/** privacy feature module (BRD p14-43, p14-46): personal-data requests, legal holds, disclosures, retention. */
@Module({ imports: [CustomersModule], controllers: [PrivacyController], providers: [PrivacyService], exports: [PrivacyService] })
export class PrivacyModule {}
