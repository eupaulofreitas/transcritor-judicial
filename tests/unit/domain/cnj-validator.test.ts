import { describe, it, expect } from 'vitest';
import {
  validateCnjProcessNumber,
  formatCnjProcessNumber,
  normalizeProcessNumber,
} from '@/domain/validation/transcription-schemas';

describe('CNJ Process Number Validator (Modulo 97 Base 10 - Resolução CNJ nº 65/2008)', () => {
  it('should validate valid CNJ numbers', () => {
    // 5001234-83.2024.8.26.0100
    expect(validateCnjProcessNumber('5001234-83.2024.8.26.0100')).toBe(true);
    // 0010982-62.2023.5.02.0042
    expect(validateCnjProcessNumber('0010982-62.2023.5.02.0042')).toBe(true);
  });

  it('should validate unformatted 20-digit string with valid checksum', () => {
    expect(validateCnjProcessNumber('50012348320248260100')).toBe(true);
  });

  it('should reject invalid checksums', () => {
    // Tampered check digit
    expect(validateCnjProcessNumber('5001234-99.2024.8.26.0100')).toBe(false);
  });

  it('should reject repeated digit sequences', () => {
    expect(validateCnjProcessNumber('1111111-11.1111.1.11.1111')).toBe(false);
  });

  it('should reject numbers with wrong lengths', () => {
    expect(validateCnjProcessNumber('12345')).toBe(false);
    expect(validateCnjProcessNumber('500123456202482601000')).toBe(false);
  });

  it('should normalize process number removing all non-digits', () => {
    expect(normalizeProcessNumber('5001234-56.2024.8.26.0100')).toBe('50012345620248260100');
  });

  it('should format 20 numeric digits into standard CNJ mask', () => {
    expect(formatCnjProcessNumber('50012345620248260100')).toBe('5001234-56.2024.8.26.0100');
  });
});
