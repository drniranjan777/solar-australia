import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentActor, RequireAnyPermission } from '../../../common/auth/decorators';
import type { Actor } from '../../../common/context/request-context';
import { ConfirmPinDto, GeoDetailsQueryDto, GeoSuggestionQueryDto } from '../dto/customers.dto';
import { AddressDetails, AddressSuggestionList, PinConfirmed, PinHistory } from '../dto/customers.response';
import { SitesService } from '../sites.service';

/** C04 site pin confirmation and pin history (BRD p7 step 2, p9 site-pin version). */
@ApiTags('Sites')
@Controller('sites')
export class SitesController {
  constructor(private readonly sites: SitesService) {}

  @Post(':siteId/pin')
  @HttpCode(200)
  @RequireAnyPermission('jobs.edit', 'customers.manage')
  @ApiOperation({ summary: 'C04 "Confirm pin": new pin version (reason required once the site has an assigned job)' })
  @ApiOkResponse({ type: PinConfirmed })
  confirm(@CurrentActor() actor: Actor, @Param('siteId', ParseUUIDPipe) siteId: string, @Body() dto: ConfirmPinDto): Promise<PinConfirmed> {
    return this.sites.confirmPin(actor, siteId, dto);
  }

  @Get(':siteId/pin-history')
  @RequireAnyPermission('jobs.edit', 'customers.manage')
  @ApiOperation({ summary: 'C04 "Pin history": every confirmed version (location access is logged)' })
  @ApiOkResponse({ type: PinHistory })
  history(@CurrentActor() actor: Actor, @Param('siteId', ParseUUIDPipe) siteId: string): Promise<PinHistory> {
    return this.sites.pinHistory(actor, siteId);
  }
}

/** C04 address lookup through the configured geocoding provider. */
@ApiTags('Sites')
@Controller('geo')
export class GeoController {
  constructor(private readonly sites: SitesService) {}

  @Get('address-suggestions')
  @RequireAnyPermission('jobs.create', 'jobs.edit', 'customers.manage')
  @ApiOperation({ summary: 'C04 address search; available=false when no lookup provider is configured (manual entry)' })
  @ApiOkResponse({ type: AddressSuggestionList })
  suggestions(@Query() query: GeoSuggestionQueryDto): Promise<AddressSuggestionList> {
    return this.sites.suggestions(query.q, query.sessionToken);
  }

  @Get('address-details/:placeId')
  @RequireAnyPermission('jobs.create', 'jobs.edit', 'customers.manage')
  @ApiOperation({ summary: 'C04 address parts and the geocoded point of a suggestion (location access is logged)' })
  @ApiOkResponse({ type: AddressDetails })
  details(@Param('placeId') placeId: string, @Query() query: GeoDetailsQueryDto): Promise<AddressDetails> {
    return this.sites.placeDetails(placeId.slice(0, 200), query.sessionToken);
  }
}
