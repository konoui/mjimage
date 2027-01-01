export class Lexer {
  public readonly eof = "\0"; // Use '\0' to represent EOF
  private position = 0;
  constructor(public readonly input: string) {}

  /** 現在位置の文字。終端では eof になる。 */
  get char(): string {
    return this.peekCharN(0);
  }

  public readChar(): string {
    if (this.position < this.input.length) this.position++;
    return this.char;
  }

  public peekCharN(n: number): string {
    return this.input[this.position + n] ?? this.eof;
  }

  public skipWhitespace(): void {
    while (/\s/.test(this.char)) this.readChar();
  }
}
