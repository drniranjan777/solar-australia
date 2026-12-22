import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../../common/auth/decorators';
import { PageQueryDto } from '../../common/http/pagination';
import { ListEnquiriesQueryDto, UpdateEnquiryDto } from './dto/website.dto';
import { CompanySignupPage, WebsiteEnquiryPage, WebsiteEnquiryResponse } from './dto/website.response';
import { WebsiteService } from './website.service';

/** Super Admin view of what arrives from the public website. */
@ApiTags('Platform · Website')
@ApiBearerAuth()
@Controller('platform/website')
export class PlatformWebsiteController {
  constructor(private readonly website: WebsiteService) {}

  @Get('enquiries')
  @RequirePermissions('platform.companies.read')
  @ApiOperation({ summary: 'Demo and contact requests, newest first' })
  @ApiOkResponse({ type: WebsiteEnquiryPage })
  enquiries(@Query() query: ListEnquiriesQueryDto): Promise<WebsiteEnquiryPage> {
    return this.website.listEnquiries(query);
  }

  @Patch('enquiries/:id')
  @RequirePermissions('platform.companies.manage')
  @ApiOperation({ summary: 'Mark a request handled, or reopen it' })
  @ApiOkResponse({ type: WebsiteEnquiryResponse })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEnquiryDto): Promise<WebsiteEnquiryResponse> {
    return this.website.updateEnquiry(id, dto);
  }

  @Get('signups')
  @RequirePermissions('platform.companies.read')
  @ApiOperation({ summary: 'Company sign-ups, newest first' })
  @ApiOkResponse({ type: CompanySignupPage })
  signups(@Query() query: PageQueryDto): Promise<CompanySignupPage> {
    return this.website.listSignups(query);
  }
}
