import { Module } from '@nestjs/common';
import { CampaignsController } from './campaigns.controller.js';
import { HealthController } from './health.controller.js';
import { PrismaService } from './prisma.service.js';
import { SampleCompanySource } from './sample-company-source.js';
import { SearchService } from './search.service.js';

@Module({
  controllers: [CampaignsController, HealthController],
  providers: [PrismaService, SampleCompanySource, SearchService],
})
export class AppModule {}
