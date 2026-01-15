import * as asn1js from 'asn1js'

interface ASN1Object {
	type: string
}

interface ASN1OID extends ASN1Object {
	type: 'oid'
	oid: string
}

interface ASN1Set extends ASN1Object {
	type: 'set'
	name: ASN1OID
	value: string
}

interface ASN1ContextTag extends ASN1Object {
	type: 'context'
	value: number
	contains: ASN1AnyJS
}

interface ASN1BitString extends ASN1Object {
	type: 'bitstring'
	value: Buffer
}

interface ASN1Struct extends ASN1Object {
	type: 'struct'
	/**
	 * Field names are optional if they appear in the schema
	 */
	fieldNames?: string[]
	contains: {
		[name: string]: ASN1AnyJS
	}
}

export type ASN1AnyJS =
	| ASN1AnyJS[]
	| bigint
	| number
	| Date
	| Buffer
	| ASN1OID
	| ASN1Set
	| ASN1ContextTag
	| ASN1BitString
	| ASN1Struct
	| string
	| boolean
	| null
type ASN1AnyASN =
	| asn1js.Sequence
	| asn1js.Set
	| asn1js.Integer
	| asn1js.GeneralizedTime
	| asn1js.Null
	| asn1js.OctetString
	| asn1js.BitString
	| asn1js.ObjectIdentifier
	| asn1js.Constructed
	| asn1js.Boolean
	| asn1js.PrintableString

export function BigIntToBuffer(value: bigint): Buffer {
	/**
	 * Convert value to Hex
	 */
	let valueStr = value.toString(16)

	/**
	 * Determine if the value is negative
	 */
	let isNegative = false
	if (valueStr.startsWith('-')) {
		isNegative = true
		valueStr = valueStr.slice(1)
	}

	/*
	 * Ensure there are an even number of hex digits
	 */
	if (valueStr.length % 2 !== 0) {
		valueStr = '0' + valueStr
	}

	/*
	 * Pad with a leading 0 byte if the MSB is 1 to avoid writing a
	 * negative number
	 */
	const leader = valueStr.slice(0, 2)
	const leaderValue = Number(`0x${leader}`)
	if (!isNegative) {
		if (leaderValue > 127) {
			valueStr = '00' + valueStr
		}
	} else {
		if (leaderValue <= 127) {
			valueStr = 'FF' + valueStr
		}
	}

	/*
	 * Convert to a buffer
	 */
	const valueBuffer = Buffer.from(valueStr, 'hex')
	return (valueBuffer);
}

function isASN1String(input: unknown): input is ASN1String {
	if (typeof input !== 'object' || input === null) {
		return (false);
	}

	if (!('type' in input) || input.type !== 'string') {
		return (false);
	}

	if (!('value' in input) || typeof input.value !== 'string') {
		return (false);
	}

	return (true);
}

function isASN1OID(input: unknown): input is ASN1OID {
	if (typeof input !== 'object' || input === null) {
		return (false);
	}

	if (!('type' in input) || input.type !== 'oid') {
		return (false);
	}

	if (!('oid' in input) || typeof input.oid !== 'string') {
		return (false);
	}

	return (true);
}

function isASN1Set(input: unknown): input is ASN1Set {
	if (typeof input !== 'object' || input === null) {
		return (false);
	}

	if (!('type' in input) || input.type !== 'set') {
		return (false);
	}

	if (!('name' in input) || !isASN1OID(input.name)) {
		return (false);
	}

	if (!('value' in input) || (typeof input.value !== 'string' && !isASN1String(input.value))) {
		return (false);
	}

	return (true);
}

function isASN1ContextTag(input: unknown): input is ASN1ContextTag {
	if (typeof input !== 'object' || input === null) {
		return (false);
	}

	if (!('type' in input) || input.type !== 'context') {
		return (false);
	}

	if (!('value' in input) || typeof input.value !== 'number') {
		return (false);
	}

	if (!('contains' in input) || input.contains === undefined) {
		return (false);
	}

	return (true);
}

function isASN1BitString(input: unknown): input is ASN1BitString {
	if (typeof input !== 'object' || input === null) {
		return (false);
	}

	if (!('type' in input) || input.type !== 'bitstring') {
		return (false);
	}

	if (!('value' in input) || !(input.value instanceof Buffer)) {
		return (false);
	}

	return (true);
}

function isASN1Struct(input: unknown): input is ASN1Struct {
	if (typeof input !== 'object' || input === null) {
		return (false);
	}

	if (!('type' in input) || input.type !== 'struct') {
		return (false);
	}

	if (!('fieldNames' in input) || !Array.isArray(input.fieldNames)) {
		return (false);
	}

	if (!('contains' in input) || typeof input.contains !== 'object' || input.contains === null) {
		return (false);
	}

	return (true);
}

const oidMapDB: { [k: string]: string } = {
	sha256: '2.16.840.1.101.3.4.2.1',
	'sha3-256': '2.16.840.1.101.3.4.2.8',
	'sha3-256WithEcDSA': '2.16.840.1.101.3.4.3.10',
	sha256WithEcDSA: '1.2.840.10045.4.3.2',
	ecdsa: '1.2.840.10045.2.1',
	ed25519: '1.3.101.112',
	secp256k1: '1.3.132.0.10',
	account: '2.23.42.2.7.11',
	serialNumber: '2.5.4.5',
	member: '2.5.4.31',
	commonName: '2.5.4.3',
	hash: '1.3.6.1.4.1.8301.3.2.2.1.1',
	hashData: '2.16.840.1.101.3.3.1.3'
}

/**
 * Convert a symbolic name into an Object Identifier (OID)
 */
function nameToOID(name: string): string {
	const oid = oidMapDB[name]
	if (oid === undefined) {
		/**
		 * If the name looks like an OID, just return it
		 */
		if (name.includes('.')) {
			return (name);
		}

		throw (new Error(`Unable to lookup OID for ${name}`));
	}

	return (oid);
}

/**
 * Convert an Object Identifier into the canonical symbolic name
 */
function oidToName(oid: string | asn1js.ObjectIdentifier): string {
	if (oid instanceof asn1js.ObjectIdentifier) {
		oid = oid.valueBlock.toString()
	}

	for (const checkName in oidMapDB) {
		const checkOID = oidMapDB[checkName]

		if (checkOID === oid) {
			return (checkName);
		}
	}

	return (oid);
}

/* XXX:TODO: This does not correctly deal with negative values */
function jsIntegerToBigInt(value: asn1js.Integer): bigint {
	const valueStr = String(value).split(':')[1].trim()

	return (BigInt(valueStr));
}

export function JStoASN1(input: ASN1AnyJS): ASN1AnyASN {
	if (Array.isArray(input)) {
		const container = new asn1js.Sequence()
		for (const item of input) {
			container.valueBlock.value.push(JStoASN1(item));
		}
		return (container);
	} else if (typeof input === 'bigint') {
		const valueHex = BigIntToBuffer(input)

		return (new asn1js.Integer({ valueHex }));
	} else if (typeof input === 'number') {
		return (new asn1js.Integer({ value: input }));
	} else if (input instanceof Date) {
		return (new asn1js.GeneralizedTime({ valueDate: input }));
	} else if (input === null) {
		return (new asn1js.Null());
	} else if (input instanceof Buffer) {
		return (new asn1js.OctetString({ isHexOnly: true, valueHex: input }));
	} else if (isASN1BitString(input)) {
		const retval = new asn1js.BitString()

		retval.valueBlock.isHexOnly = true
		retval.valueBlock.valueHex = input.value

		return (retval);
	} else if (isASN1OID(input)) {
		const oid = nameToOID(input.oid)

		return (new asn1js.ObjectIdentifier({ value: oid }));
	} else if (isASN1Set(input)) {
		const setContainer = new asn1js.Set()
		const sequenceContainer = new asn1js.Sequence()
		sequenceContainer.valueBlock.value.push(JStoASN1(input.name))
		sequenceContainer.valueBlock.value.push(JStoASN1(input.value))
		setContainer.valueBlock.value.push(sequenceContainer)
		return (setContainer);
	} else if (isASN1ContextTag(input)) {
		const constructedObject = new asn1js.Constructed()
		constructedObject.idBlock.tagClass = 3 /* Context Specific */
		constructedObject.idBlock.tagNumber = input.value
		constructedObject.valueBlock.value.push(JStoASN1(input.contains))
		return (constructedObject);
	} else if (isASN1Struct(input)) {
		// Structs are encoded as sequences
		const structContainer = new asn1js.Sequence()
		if (input.fieldNames === undefined) {
			throw (new Error('internal error: ASN1Struct is missing fieldNames'));
		}

		for (const fieldName of input.fieldNames) {
			const fieldValue = input.contains[fieldName]
			if (fieldValue === undefined) {
				// Skip over undefined values, they should be "optional" in the schema
				continue
			}

			structContainer.valueBlock.value.push(JStoASN1(fieldValue))
		}
		return (structContainer);
	} else if (typeof input === 'string') {
		return (new asn1js.PrintableString({ value: input }));
	} else if (typeof input === 'boolean') {
		const retval = new asn1js.Boolean({ value: input })

		return (retval);
	}

	throw (new Error(
		`Unsupported JavaScript type ${typeof input} ${JSON.stringify(input)}`
	));
}

export function ASN1toJS(input: ArrayBuffer): ASN1AnyJS {
	/**
	 * Parse BER encoded data into objects
	 */
	const result = asn1js.fromBER(input).result;

	if (result instanceof asn1js.Sequence) {
		const retval: ASN1AnyJS[] = []
		for (const part of result.valueBlock.value) {
			retval.push(ASN1toJS(part.valueBeforeDecode))
		}

		return (retval);
	} else if (result instanceof asn1js.Set) {
		const sequences = result.valueBlock.value
		if (sequences.length !== 1) {
			throw (new Error(
				'internal error: We only know how to handle sets with 1 sequence'
			));
		}

		const sequence = sequences[0]
		if (!(sequence instanceof asn1js.Sequence)) {
			throw (new Error('internal error: Set must contain 1 sequence'));
		}

		const sequenceData = sequence.valueBlock.value
		if (sequenceData.length !== 2) {
			throw (new Error('internal error: Set->Sequence must contain 2 values'));
		}

		const name = ASN1toJS(sequenceData[0].valueBeforeDecode)
		const value = ASN1toJS(sequenceData[1].valueBeforeDecode)

		if (!isASN1OID(name)) {
			throw (new Error(
				`internal error: Set->Sequence->Name must be an OID, got ${String(name)}`
			));
		}

		if (typeof value !== 'string') {
			throw (new Error(
				`internal error: Set->Sequence->Value must be a string, got ${String(value)}`
			));
		}

		const retval: ASN1Set = {
			type: 'set',
			name: name,
			value: value
		}

		return (retval);
	} else if (result instanceof asn1js.Integer) {
		return (jsIntegerToBigInt(result));
	} else if (
		result instanceof asn1js.GeneralizedTime ||
		result instanceof asn1js.UTCTime
	) {
		return (result.toDate());
	} else if (result instanceof asn1js.Null) {
		return (null);
	} else if (result instanceof asn1js.OctetString) {
		return (Buffer.from(result.valueBlock.valueHex));
	} else if (result instanceof asn1js.BitString) {
		const retval: ASN1BitString = {
			type: 'bitstring',
			value: Buffer.from(result.valueBlock.valueHex)
		}

		return (retval);
	} else if (result instanceof asn1js.ObjectIdentifier) {
		const retval: ASN1OID = {
			type: 'oid',
			oid: oidToName(result)
		}

		return (retval);
	} else if (result instanceof asn1js.Boolean) {
		return (result.valueBlock.value);
	} else if (
		result instanceof asn1js.PrintableString ||
		result instanceof asn1js.BmpString ||
		result instanceof asn1js.CharacterString ||
		result instanceof asn1js.IA5String ||
		result instanceof asn1js.GeneralString ||
		result instanceof asn1js.GraphicString
	) {
		return (result.valueBlock.value);
	} else if (result instanceof asn1js.Constructed) {
		if (result.idBlock.tagClass === 3 /* Context-Specific */) {
			if (result.valueBlock.value.length !== 1) {
				throw (new Error(
					'internal error: Constructed values may only contain 1 value'
				));
			}

			const retval: ASN1ContextTag = {
				type: 'context',
				value: result.idBlock.tagNumber,
				contains: ASN1toJS(result.valueBlock.value[0].valueBeforeDecode)
			}

			return (retval);
		}
	}

	let typeName = '<unknown>'
	if (result.constructor?.name) {
		typeName = result.constructor.name
	}

	let stringRep
	try {
		stringRep = JSON.stringify(result)
	} catch {
		try {

			stringRep = String(result)
		} catch {
			/* Ignored error */
		}
	}

	throw (new Error(
		`Unsupported ASN.1 type ${typeof result} ${typeName} ${stringRep}`
	));
}
