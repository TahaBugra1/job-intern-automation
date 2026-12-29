import { Module } from '@nestjs/common';
import { CampaignsController } from './campaigns.controller.js';
import { HealthController } from './health.controller.js';
import { PrismaService } from './prisma.service.js';

@Module({
  controllers: [CampaignsController, HealthController],
  providers: [PrismaService],
})
export class AppModule {}
