import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, RenderTarget, Scene } from 'three/webgpu';
import { getSharedRenderer } from '../../nodes/tsl/gpu-test-utils.js';

// A quad covering the view with its left half in material group 0 and its right half in group 1.

function createSplitQuad() {

	const quad = ( x0, x1 ) => [ x0, - 1, 0, x1, - 1, 0, x1, 1, 0, x0, - 1, 0, x1, 1, 0, x0, 1, 0 ];

	const geometry = new BufferGeometry();
	geometry.setAttribute( 'position', new Float32BufferAttribute( [ ...quad( - 1, 0 ), ...quad( 0, 1 ) ], 3 ) );
	geometry.addGroup( 0, 6, 0 );
	geometry.addGroup( 6, 6, 1 );

	return geometry;

}

function nextFrame() {

	return new Promise( resolve => requestAnimationFrame( resolve ) );

}

export default QUnit.module( 'Renderers', () => {

	QUnit.module( 'Common', () => {

		QUnit.module( 'OcclusionQueries', () => {

			// The subject has an opaque and a transparent material group, so its draws are split
			// between the opaque and transparent phases. An ordinary opaque mesh behind it is drawn
			// in between, so the subject needs two queries.

			const cases = [
				{ name: 'opaque part hidden, transparent part visible', blockerWidth: 1, expected: false },
				{ name: 'both parts hidden', blockerWidth: 2, expected: true }
			];

			for ( const backend of [ 'webgpu', 'webgl' ] ) {

				for ( const { name, blockerWidth, expected } of cases ) {

					QUnit.test( `object with draws in both phases: ${ name } [${ backend }]`, async ( assert ) => {

						const renderer = await getSharedRenderer( backend );

						if ( renderer === null ) {

							assert.ok( true, `SKIPPED: ${ backend } is not available.` );
							return;

						}

						const target = new RenderTarget( 4, 2 );
						const camera = new OrthographicCamera( - 1, 1, 1, - 1, 0.1, 10 );
						camera.position.z = 3;

						const opaque = new MeshBasicMaterial( { color: 0x0000ff } );
						const transparent = new MeshBasicMaterial( { color: 0xff0000, transparent: true, opacity: 0.5, depthWrite: false } );
						const gray = new MeshBasicMaterial( { color: 0x808080 } );

						const subject = new Mesh( createSplitQuad(), [ opaque, transparent ] );
						subject.occlusionTest = true;

						const blocker = new Mesh( new PlaneGeometry( blockerWidth, 2 ), gray );
						blocker.position.set( ( blockerWidth - 2 ) / 2, 0, 1 );

						const spacer = new Mesh( new PlaneGeometry( 2, 2 ), gray );
						spacer.position.z = - 1;

						const scene = new Scene();
						scene.add( subject, blocker, spacer );

						let occluded;

						const device = backend === 'webgpu' ? renderer.backend.device : null;

						renderer.setRenderTarget( target );

						try {

							await renderer.compileAsync( scene, camera );

							// isOccluded() is only valid during a render() call, compileAsync() runs onBeforeRender() as well

							subject.onBeforeRender = () => {

								occluded = renderer.isOccluded( subject );

							};

							if ( device !== null ) device.pushErrorScope( 'validation' );

							// query results are read back asynchronously and become visible a few frames later

							for ( let frame = 0; frame < 6; frame ++ ) {

								renderer.render( scene, camera );
								await renderer.readRenderTargetPixelsAsync( target, 0, 0, 1, 1 );
								await nextFrame();

							}

							if ( device !== null ) {

								const error = await device.popErrorScope();
								assert.strictEqual( error, null, error ? error.message : 'No validation errors.' );

							}

							assert.strictEqual( occluded, expected, `isOccluded() is ${ expected }.` );

						} finally {

							renderer.setRenderTarget( null );
							target.dispose();
							subject.geometry.dispose();
							blocker.geometry.dispose();
							spacer.geometry.dispose();
							opaque.dispose();
							transparent.dispose();
							gray.dispose();

						}

					} );

				}

			}

		} );

	} );

} );
