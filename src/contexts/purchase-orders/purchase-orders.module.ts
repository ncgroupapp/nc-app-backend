import { Module } from "@nestjs/common";
import { SolicitudesModule } from "../solicitudes/solicitudes.module";
import { PurchaseOrderControlService } from "./purchase-order-control.service";
import { PurchaseOrderInboxService } from "./purchase-order-inbox.service";
import { PurchaseOrdersController } from "./purchase-orders.controller";
import { PurchaseOrdersService } from "./purchase-orders.service";

@Module({
  imports: [SolicitudesModule],
  controllers: [PurchaseOrdersController],
  providers: [PurchaseOrdersService, PurchaseOrderControlService, PurchaseOrderInboxService],
})
export class PurchaseOrdersModule {}
