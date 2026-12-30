import { MiddlewareConsumer, Module, NestModule, RequestMethod } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { HealthModule } from "@/app/health/health.module";

import { DatabaseModule } from "@/shared/database/database.module";
import { LoggerModule } from "@/shared/logger/logger.module";

import { UserModule } from "@/contexts/users/user.module";
import { AuthModule } from "@/contexts/auth/auth.module";
import { ProductsModule } from "../contexts/products/products.module";
import { ProvidersModule } from "../contexts/providers/providers.module";
import { ClientsModule } from "../contexts/clients/clients.module";
import { OffersModule } from "../contexts/offers/offers.module";
import { QuotationModule } from "../contexts/quotation/quotation.module";
import { LicitationsModule } from "../contexts/licitations/licitations.module";
import { AdjudicationsModule } from "../contexts/adjudications/adjudications.module";
import { DeliveriesModule } from "../contexts/deliveries/deliveries.module";
import { ImportsModule } from "../contexts/imports/imports.module";
import { ManualsModule } from "../contexts/manuals/manuals.module";
import { BrandsModule } from "@/contexts/brands/brands.module";
import { StockModule } from "../contexts/stock/stock.module";
import { SolicitudesModule } from "../contexts/solicitudes/solicitudes.module";
import { ProfitabilityModule } from "../contexts/profitability/profitability.module";
import { RemitosModule } from "../contexts/remitos/remitos.module";
import { DashboardModule } from "../contexts/dashboard/dashboard.module";
import { BillingModule } from "../contexts/billing/billing.module";
import { CertificatesModule } from "../contexts/certificates/certificates.module";
import { PurchaseOrdersModule } from "../contexts/purchase-orders/purchase-orders.module";
import { CollectionsModule } from "../contexts/collections/collections.module";
import { BanksModule } from "../contexts/banks/banks.module";

import { AuthMiddleware } from "@/src/contexts/auth/middlewares/auth.middleware";
import { LoggerMiddleware } from "@/shared/logger/logger.middleware";
import { CorrelationIdMiddleware } from "@/shared/middlewares/correlation-id.middleware";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    DatabaseModule,
    LoggerModule,
    HealthModule,
    UserModule,
    AuthModule,
    ProductsModule,
    ProvidersModule,
    ClientsModule,
    OffersModule,
    QuotationModule,
    LicitationsModule,
    AdjudicationsModule,
    DeliveriesModule,
    ImportsModule,
    ManualsModule,
    BrandsModule,
    StockModule,
    SolicitudesModule,
    ProfitabilityModule,
    RemitosModule,
    DashboardModule,
    BillingModule,
    CertificatesModule,
    PurchaseOrdersModule,
    CollectionsModule,
    BanksModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): any {
    consumer
      .apply(AuthMiddleware)
      .exclude(
        { path: "/auth/login", method: RequestMethod.POST },
        { path: "/auth/login", method: RequestMethod.OPTIONS },
        { path: "/api", method: RequestMethod.GET },
        { path: "/api/(.*)", method: RequestMethod.GET },
        // Google redirects the browser here after authorizing a mailbox (protected by a signed state)
        { path: "/solicitudes/mail/callback", method: RequestMethod.GET },
        // The folder agent authenticates with BILLING_SYNC_TOKEN (checked in BillingController)
        { path: "/billing/sync", method: RequestMethod.POST },
      )
      .forRoutes("*");

    consumer.apply(LoggerMiddleware).forRoutes("*");
    consumer.apply(CorrelationIdMiddleware).forRoutes("*");
  }
}
