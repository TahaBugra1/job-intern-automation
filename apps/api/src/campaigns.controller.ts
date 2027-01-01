import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { z } from 'zod';
import {
  type Assessment,
  assessmentSchema,
  createCampaignSchema,
  type CreateCampaign,
  type Shortlist,
  shortlistSchema,
} from './campaign-input.js';
import { PrismaService } from './prisma.service.js';
import { SearchService } from './search.service.js';
import { ShortlistService } from './shortlist.service.js';

@Controller('campaigns')
export class CampaignsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly searchService: SearchService,
    private readonly shortlistService: ShortlistService,
  ) {}

  @Post()
  create(@Body({ schema: createCampaignSchema }) input: CreateCampaign) {
    return this.prisma.campaign.create({ data: input });
  }

  @Get()
  list() {
    return this.prisma.campaign.findMany({
      // The id keeps the order fixed for campaigns with the same time.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  @Get(':id')
  async find(@Param('id', { schema: z.uuid() }) id: string) {
    const campaign = await this.prisma.campaign.findUnique({ where: { id } });
    if (!campaign) throw new NotFoundException('Campaign not found');
    return campaign;
  }

  @Post(':id/searches')
  @HttpCode(200)
  search(@Param('id', { schema: z.uuid() }) id: string) {
    return this.searchService.search(id);
  }

  @Get(':id/results')
  results(@Param('id', { schema: z.uuid() }) id: string) {
    return this.searchService.results(id);
  }

  @Get(':id/shortlist')
  shortlist(@Param('id', { schema: z.uuid() }) id: string) {
    return this.searchService.results(id, { onlyShortlisted: true });
  }

  @Put(':id/shortlist')
  async replaceShortlist(
    @Param('id', { schema: z.uuid() }) id: string,
    @Body({ schema: shortlistSchema }) { companyIds }: Shortlist,
  ) {
    await this.shortlistService.replace(id, companyIds);
    return this.shortlist(id);
  }

  @Put(':id/shortlist/:companyId/assessment')
  assess(
    @Param('id', { schema: z.uuid() }) id: string,
    @Param('companyId', { schema: z.uuid() }) companyId: string,
    @Body({ schema: assessmentSchema }) assessment: Assessment,
  ) {
    return this.shortlistService.assess(id, companyId, assessment);
  }
}
