export abstract class DomainError extends Error {
  public abstract readonly code: string;
  public readonly timestamp: string;

  constructor(message: string) {
    super(message);
    this.name = this.constructor.name;
    this.timestamp = new Date().toISOString();
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class ValidationError extends DomainError {
  public readonly code = 'VALIDATION_ERROR';
  public readonly details: Record<string, string[]>;

  constructor(message: string, details: Record<string, string[]> = {}) {
    super(message);
    this.details = details;
  }
}

export class NotFoundError extends DomainError {
  public readonly code = 'NOT_FOUND';
  public readonly entityName: string;
  public readonly entityId: string;

  constructor(entityName: string, entityId: string) {
    super(`${entityName} with id "${entityId}" was not found.`);
    this.entityName = entityName;
    this.entityId = entityId;
  }
}

export class ConflictError extends DomainError {
  public readonly code = 'CONFLICT';

  constructor(message: string) {
    super(message);
  }
}

export class UnauthorizedError extends DomainError {
  public readonly code = 'UNAUTHORIZED';

  constructor(message: string = 'Acesso não autorizado ou credenciais inválidas.') {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  public readonly code = 'FORBIDDEN';

  constructor(message: string = 'Você não possui permissão para acessar ou alterar este recurso.') {
    super(message);
  }
}

export class InvalidStateTransitionError extends DomainError {
  public readonly code = 'INVALID_STATE_TRANSITION';
  public readonly fromStatus: string;
  public readonly toStatus: string;

  constructor(fromStatus: string, toStatus: string) {
    super(`Cannot transition transcription job from status "${fromStatus}" to "${toStatus}".`);
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
  }
}
