import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { createCampaignSchema, type CreateCampaign } from './campaign-input.js';
import { PrismaService } from './prisma.service.js';
import { SearchService } from './search.service.js';

@Controller('campaigns')
export class CampaignsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly searchService: SearchService,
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
}
