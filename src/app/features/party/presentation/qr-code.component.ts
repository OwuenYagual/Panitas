import { Component, Input } from '@angular/core';
import { createQrMatrix } from './qr-code';

@Component({
  selector: 'app-qr-code',
  standalone: true,
  template: `
    <svg
      class="qr"
      viewBox="0 0 37 37"
      role="img"
      [attr.aria-label]="'Código QR para unirse a la salida'"
    >
      <rect width="33" height="33" fill="white" />
      @for (row of rows; track $index; let y = $index) {
        @for (cell of row; track $index; let x = $index) {
          @if (cell) {
            <rect [attr.x]="x + 4" [attr.y]="y + 4" width="1" height="1" fill="#17211d" />
          }
        }
      }
    </svg>
  `,
  styles: [
    `
      .qr {
        display: block;
        width: min(100%, 280px);
        height: auto;
        shape-rendering: crispEdges;
        border-radius: 16px;
        background: white;
        padding: 8px;
      }
    `,
  ],
})
export class QrCodeComponent {
  rows: boolean[][] = [];
  @Input({ required: true }) set value(value: string) {
    try {
      this.rows = createQrMatrix(value);
    } catch {
      this.rows = [];
    }
  }
}
