import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MoneyDto } from '../../../platform/http/money.dto.js';
import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  type PaymentMethod,
  type PaymentProvider,
} from '../application/payment-ports.js';

// Plain string, number and boolean fields are documented by the Swagger plugin from their types and comments;
// fields holding other DTOs, lists, dates, enums, objects or null declare their type with @ApiProperty
// (DEVELOPMENT_GUIDE.md).

const NOT_BLANK = { context: { message: 'No puede estar vacío.' } };

/** Request of `POST /v1/me/orders/{publicCode}/payments` (UC-PAY-01, API_SPEC.md §16.2). */
export class StartCustomerPaymentDto {
  @ApiProperty({
    enum: PAYMENT_PROVIDERS,
    description:
      'Hoy solo `MANUAL`, y solo si el pago manual está habilitado; PayPal no está habilitado (ADR-0040).',
  })
  @IsIn(PAYMENT_PROVIDERS)
  provider: PaymentProvider;
}

/** Request of `POST /v1/orders/{publicCode}/payments` (UC-PAY-01, API_SPEC.md §16.2). */
export class StartGuestPaymentDto extends StartCustomerPaymentDto {
  /** El carrito de origen de la orden: prueba que quien paga es quien compró (ADR-0063). */
  @IsUUID('all')
  cartId: string;
}

/** What the customer must do to pay (API_SPEC.md §16.2). */
export class PaymentActionDto {
  @ApiProperty({
    enum: ['PAY_IN_STORE'],
    description: 'Extensible: `REDIRECT` llegará con PayPal.',
  })
  type: string;

  /**
   * El código público de la orden, para presentarlo en la tienda.
   * @example 'K7M4-Q9XA'
   */
  orderCode: string;

  /** El monto por pagar. */
  @ApiProperty({ type: () => MoneyDto })
  amount: MoneyDto;

  /**
   * Qué hacer para pagar, para mostrarlo a quien compra.
   * @example 'Presenta este código en la tienda para pagar.'
   */
  instructions: string;
}

/** Response of starting a payment (API_SPEC.md §16.2). */
export class PaymentStartDto {
  /** El pago de la orden. */
  @ApiProperty({ format: 'uuid' })
  paymentId: string;

  /** `MANUAL`, el pago en la tienda. */
  @ApiProperty({ enum: PAYMENT_PROVIDERS })
  provider: string;

  /** Siempre `PENDING`: el pago todavía no se hace. */
  @ApiProperty({ enum: ['PENDING'] })
  status: string;

  /** El total de la orden. */
  @ApiProperty({ type: () => MoneyDto })
  amount: MoneyDto;

  /** Lo que quien compra debe hacer para pagar. */
  @ApiProperty({ type: () => PaymentActionDto })
  action: PaymentActionDto;
}

/** Request of `POST /v1/admin/orders/{orderId}/manual-capture` (UC-PAY-02, ADR-0134). */
export class ManualCaptureDto {
  /**
   * Comprobante de la tienda, de 1 a 100 caracteres.
   * @example 'Ticket 00452'
   */
  @IsString()
  @Length(1, 100)
  @Matches(/\S/, NOT_BLANK)
  reference: string;

  @ApiPropertyOptional({
    enum: PAYMENT_METHODS,
    description:
      'Cómo se cobró: `CASH` (efectivo), `CARD_TERMINAL` (terminal bancaria) o `TRANSFER` (transferencia). Sin él, el pago queda sin método (ADR-0161).',
  })
  @IsOptional()
  @IsIn(PAYMENT_METHODS)
  method?: PaymentMethod;

  /**
   * Nota de hasta 500 caracteres; queda en la auditoría: no escribas datos personales.
   * @example 'Pagó con dos tarjetas'
   */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Request of `POST /v1/admin/orders/{orderId}/partial-payments` (ADR-0174). */
export class PartialPaymentDto {
  /**
   * Lo que se abona, en centavos, de 1 al saldo: lo que falta por cobrar. El que completa el total cobra la venta.
   * @example 50000
   */
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  amount: number;

  /**
   * Comprobante de la tienda, de 1 a 100 caracteres.
   * @example 'Ticket 00452'
   */
  @IsString()
  @Length(1, 100)
  @Matches(/\S/, NOT_BLANK)
  reference: string;

  @ApiPropertyOptional({
    enum: PAYMENT_METHODS,
    description:
      'Cómo se cobró: `CASH` (efectivo), `CARD_TERMINAL` (terminal bancaria) o `TRANSFER` (transferencia). Sin él, el abono queda sin método (ADR-0161).',
  })
  @IsOptional()
  @IsIn(PAYMENT_METHODS)
  method?: PaymentMethod;

  /**
   * Nota de hasta 500 caracteres; queda en la auditoría: no escribas datos personales.
   * @example 'Anticipo de la reparación'
   */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
