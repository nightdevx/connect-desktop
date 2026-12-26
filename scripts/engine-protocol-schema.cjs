// Compares the TypeScript mirror of an engine's protocol with the committed copy
// of the engine's JSON schema: every command and event must have the schema's
// fields, optionality and literal values, read from the TypeScript compiler.
// Used by check-screen-engine.cjs and check-voice-engine.cjs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const projectRoot = path.join(__dirname, "..");

/** `types` and `schema` are paths in the repo; the rest names exports of `types`. Throws on a difference. */
exports.compareProtocol = (files) => {
  const schema = JSON.parse(fs.readFileSync(path.join(projectRoot, files.schema), "utf8"));
  const deref = (node) => {
    while (node && node.$ref) node = schema.$defs[node.$ref.replace("#/$defs/", "")];
    return node;
  };

  const protocolFile = path.join(projectRoot, files.types);
  const program = ts.createProgram([protocolFile], { strict: true, noEmit: true });
  const checker = program.getTypeChecker();
  const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(protocolFile));
  const exported = new Map(checker.getExportsOfModule(moduleSymbol).map((symbol) => [symbol.name, symbol]));
  const exportedType = (name) => checker.getDeclaredTypeOfSymbol(exported.get(name));

  // A type as its union members, undefined left out: an optional field reads as
  // T | undefined, and the schema knows no undefined.
  const partsOf = (type) =>
    (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & ts.TypeFlags.Undefined));
  const literalSet = (parts, where) =>
    parts.map((t) => {
      if (t.flags & ts.TypeFlags.Null) return null;
      assert.ok(t.isLiteral() || t.flags & ts.TypeFlags.BooleanLiteral, `${where}: ${checker.typeToString(t)} is not a literal`);
      return t.value;
    });
  const kindOf = (parts, where) => {
    if (parts.length > 0 && parts.every((t) => t.flags & ts.TypeFlags.BooleanLiteral)) return "boolean";
    assert.equal(parts.length, 1, `${where}: unexpected union ${parts.map((t) => checker.typeToString(t)).join(" | ")}`);
    const [type] = parts;
    if (type.flags & ts.TypeFlags.String) return "string";
    if (type.flags & ts.TypeFlags.Number) return "number";
    if (checker.isArrayType(type)) return "array";
    if (type.flags & ts.TypeFlags.Object) return "object";
    return checker.typeToString(type);
  };

  const isNull = (t) => t.flags & ts.TypeFlags.Null;

  // Compares one schema node with one TS type (as its union members), recursing
  // into objects, arrays and tagged unions. `where` names the spot on failure.
  const compare = (node, parts, where) => {
    node = deref(node);
    if (node.const !== undefined) {
      assert.deepEqual(literalSet(parts, where), [node.const], `${where}: const`);
      return;
    }
    if (node.enum) {
      assert.deepEqual(literalSet(parts, where).sort(), [...node.enum].sort(), `${where}: enum`);
      return;
    }
    if (node.anyOf) {
      // Something, or null.
      const [branch, none] = node.anyOf;
      assert.ok(node.anyOf.length === 2 && none.type === "null", `${where}: anyOf is not "T or null"`);
      assert.ok(parts.some(isNull), `${where}: nullability`);
      compare(branch, parts.filter((t) => !isNull(t)), where);
      return;
    }
    if (node.oneOf) {
      assert.equal(parts.length, node.oneOf.length, `${where}: union size`);
      for (const branch of node.oneOf) {
        const [key, tag] = Object.entries(deref(branch).properties)
          .filter(([, prop]) => prop.const !== undefined)
          .map(([name, prop]) => [name, prop.const])[0];
        const member = parts.find((m) => {
          const prop = m.getProperty(key);
          return prop && checker.getTypeOfSymbol(prop).value === tag;
        });
        assert.ok(member, `${where}: no TS member with ${key} = ${tag}`);
        compare(branch, [member], `${where}[${tag}]`);
      }
      return;
    }
    const types = Array.isArray(node.type) ? node.type : [node.type];
    assert.equal(parts.some(isNull), types.includes("null"), `${where}: nullability`);
    parts = parts.filter((t) => !isNull(t));
    const wanted = types.filter((t) => t !== "null")[0];
    assert.equal(kindOf(parts, where), wanted === "integer" ? "number" : wanted, `${where}: type`);
    if (wanted === "array") {
      compare(node.items, partsOf(checker.getTypeArguments(parts[0])[0]), `${where}[]`);
    } else if (wanted === "object" && node.properties) {
      const props = parts[0].getProperties();
      assert.deepEqual(props.map((p) => p.name).sort(), Object.keys(node.properties).sort(), `${where}: fields`);
      const required = new Set(node.required ?? []);
      for (const prop of props) {
        const optional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
        assert.equal(optional, !required.has(prop.name), `${where}.${prop.name}: optionality`);
        compare(node.properties[prop.name], partsOf(checker.getTypeOfSymbol(prop)), `${where}.${prop.name}`);
      }
    } else if (wanted === "object") {
      // A free-form object in the schema (stats rows, encoder caps, attributes): a record.
      const [index] = checker.getIndexInfosOfType(parts[0]);
      assert.ok(index, `${where}: expected a Record`);
      if (typeof node.additionalProperties === "object") {
        compare(node.additionalProperties, partsOf(index.type), `${where}{}`);
      }
    }
  };

  compare(schema.$defs.command, partsOf(exportedType(files.command)), "command");
  compare(schema.$defs.event, partsOf(exportedType(files.event)), "event");
  const version = partsOf(checker.getTypeOfSymbol(exported.get(files.version)));
  assert.deepEqual(literalSet(version, "version"), [schema.$defs.ready.properties.protocol.const], files.version);
};
