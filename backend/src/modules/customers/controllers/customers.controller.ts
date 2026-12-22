import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission, RequirePermissions } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { CustomersService } from '../customers.service';
import { Idempotent } from '../../../core/idempotency/idempotent.decorator';
import { ArchiveCustomerDto, CustomerQueryDto, MatchCustomerDto, SuburbQueryDto, UpdateCustomerDto } from '../dto/customers.dto';
import { CustomerDetail, CustomerMatchList, CustomerPage, CustomerUpdated, SuburbList } from '../dto/customers.response';

/** Customer directory (C32), customer detail (UI-CA-03) and the C03 existing-customer match. */
@ApiTags('Customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'C32 customer directory (search, type, suburbs, recent jobs)' })
  @ApiOkResponse({ type: CustomerPage })
  list(@CurrentActor() actor: Actor, @Query() query: CustomerQueryDto): Promise<CustomerPage> {
    return this.customers.list(actor, query);
  }

  @Get('suburbs')
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'C32 suburb filter options (distinct site suburbs)' })
  @ApiOkResponse({ type: SuburbList })
  async suburbs(@CurrentActor() actor: Actor, @Query() query: SuburbQueryDto): Promise<SuburbList> {
    return { items: await this.customers.suburbs(actor, query.q) };
  }

  @Post('match')
  @HttpCode(200)
  @RequireAnyPermission('jobs.create', 'jobs.edit', 'customers.manage')
  @ApiOperation({ summary: 'C03 "Existing customer found": match on mobile or email (values in the body, masked in the answer)' })
  @ApiOkResponse({ type: CustomerMatchList })
  match(@CurrentActor() actor: Actor, @Body() dto: MatchCustomerDto): Promise<CustomerMatchList> {
    return this.customers.match(actor, dto);
  }

  @Get(':customerId')
  @RequirePermissions('customers.read')
  @ApiOperation({ summary: 'UI-CA-03 customer detail with sites and jobs' })
  @ApiOkResponse({ type: CustomerDetail })
  get(@CurrentActor() actor: Actor, @Param('customerId', ParseUUIDPipe) customerId: string): Promise<CustomerDetail> {
    return this.customers.detail(actor, customerId);
  }

  @Patch(':customerId')
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'UI-CA-03 "Edit details" (rowVersion required; contact fields need customers.contact_details)' })
  @ApiOkResponse({ type: CustomerUpdated })
  async update(@CurrentActor() actor: Actor, @Param('customerId', ParseUUIDPipe) customerId: string, @Body() dto: UpdateCustomerDto): Promise<CustomerUpdated> {
    return { customer: await this.customers.update(actor, customerId, dto) };
  }

  @Post(':customerId/archive')
  @RequirePermissions('customers.manage')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'C32 archive: hidden from the directory and pickers; jobs keep their customer (422 CUSTOMER_HAS_OPEN_JOBS)' })
  @ApiOkResponse({ type: CustomerUpdated })
  async archive(
    @CurrentActor() actor: Actor,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: ArchiveCustomerDto,
  ): Promise<CustomerUpdated> {
    return { customer: await this.customers.archive(actor, customerId, dto) };
  }

  @Post(':customerId/restore')
  @RequirePermissions('customers.manage')
  @Idempotent()
  @HttpCode(200)
  @ApiOperation({ summary: 'C32 restore an archived customer (422 CUSTOMER_DEIDENTIFIED when their identity was removed)' })
  @ApiOkResponse({ type: CustomerUpdated })
  async restore(
    @CurrentActor() actor: Actor,
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() dto: ArchiveCustomerDto,
  ): Promise<CustomerUpdated> {
    return { customer: await this.customers.restore(actor, customerId, dto) };
  }
}
